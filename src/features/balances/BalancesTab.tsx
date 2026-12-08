import { useMemo, useState } from 'react';
import { ArrowRight, BadgeCheck, CheckCircle2, HandCoins, HelpCircle, QrCode, Share2, Undo2 } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { toast } from 'sonner';
import { computeLedger, explainBalance, formatMoney, toDecimalString, type Transfer } from '@/domain';
import { Button } from '@/components/ui/Button';
import { Avatar, Badge, EmptyState, Money } from '@/components/ui/misc';
import { Sheet } from '@/components/ui/Sheet';
import { useTrip } from '@/features/trip/TripContext';
import { deletePayment, recordPayment } from '@/services/tripService';
import { cn, errorMessage, fmtDate, fmtDateTime, startOfDay, tripDay } from '@/lib/utils';
import { settlementText, shareText } from '@/features/summary/exports';

export function BalancesTab() {
  const { ledger, plan, members, currency, actor, trip, expenses, payments, nameOf, isAdmin } = useTrip();
  const [why, setWhy] = useState<string | null>(null);
  const [pay, setPay] = useState<Transfer | null>(null);

  // Running balance at any point in the trip (requirement 4.4).
  const days = useMemo(() => {
    const first = Math.min(trip.startDate, ...expenses.map((e) => e.date));
    const last = Math.max(Date.now(), trip.endDate, ...expenses.map((e) => e.date));
    return Math.max(1, tripDay(first, last));
  }, [trip, expenses]);
  const [asOfDay, setAsOfDay] = useState<number | null>(null);
  const asOf = asOfDay === null ? undefined : startOfDay(trip.startDate) + asOfDay * 86_400_000 - 1;
  const view = useMemo(
    () => (asOf === undefined ? ledger : computeLedger(members, expenses, payments, { asOf })),
    [asOf, ledger, members, expenses, payments],
  );

  const me = view.get(actor.uid);
  const maxAbs = Math.max(1, ...[...view.values()].map((r) => Math.abs(r.net)));
  const settled = expenses.length > 0 && plan.transfers.length === 0;

  async function shareSettlement() {
    const text = settlementText(trip.name, plan.transfers, nameOf, currency);
    const ok = await shareText(trip.name, text);
    if (ok === 'copied') toast.success('Settlement copied. Paste it in your group chat.');
  }

  if (members.length === 0) return null;

  return (
    <section aria-labelledby="bal-heading" className="grid gap-6 lg:grid-cols-[1fr_1fr]">
      <div className="space-y-4">
        <h2 id="bal-heading" className="text-2xl font-extrabold">
          Balances
        </h2>

        <div
          className={cn(
            'rounded-[var(--radius-card)] p-5',
            !me || me.net === 0 ? 'bg-surface-2' : me.net > 0 ? 'bg-owed-soft' : 'bg-owes-soft',
          )}
        >
          <p className="text-sm font-semibold text-muted">{asOf === undefined ? 'Right now' : `At the end of Day ${asOfDay}`}</p>
          <p className={cn('mt-1 font-display text-3xl font-extrabold', me && me.net > 0 ? 'text-owed' : me && me.net < 0 ? 'text-owes' : '')}>
            {!me || me.net === 0 ? 'You are all square' : me.net > 0 ? `You get back ${formatMoney(me.net, currency)}` : `You owe ${formatMoney(-me.net, currency)}`}
          </p>
          {me ? (
            <p className="mt-1 text-sm text-muted">
              You paid {formatMoney(me.paid, currency)} and your share is {formatMoney(me.consumed, currency)}
              {me.sent || me.received ? `, settled ${formatMoney(me.sent - me.received, currency, { signed: true })}` : ''}.
            </p>
          ) : null}
        </div>

        <div className="card p-4">
          <label htmlFor="asof" className="flex items-center justify-between text-sm font-semibold">
            <span>Balance as of</span>
            <span className="text-muted">{asOfDay === null ? 'Now' : `Day ${asOfDay}, ${fmtDate(startOfDay(trip.startDate) + (asOfDay - 1) * 86_400_000)}`}</span>
          </label>
          <input
            id="asof"
            type="range"
            min={1}
            max={days + 1}
            value={asOfDay ?? days + 1}
            onChange={(e) => {
              const v = Number(e.target.value);
              setAsOfDay(v > days ? null : v);
            }}
            className="mt-2 w-full accent-[var(--brand)]"
            aria-valuetext={asOfDay === null ? 'Now' : `Day ${asOfDay}`}
          />
        </div>

        <ul className="card divide-y divide-line" aria-label="Everyone's balance">
          {members.map((m) => {
            const r = view.get(m.id);
            if (!r) return null;
            const width = `${(Math.abs(r.net) / maxAbs) * 50}%`;
            return (
              <li key={m.id} className="px-4 py-3">
                <div className="flex items-center gap-3">
                  <Avatar id={m.id} name={m.name} size={34} muted={m.leftAt !== null} />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 font-semibold">
                      <span className="truncate">{nameOf(m.id)}</span>
                      {m.leftAt ? <Badge>Left Day {tripDay(trip.startDate, m.leftAt)}</Badge> : null}
                      {m.joinedAt > startOfDay(trip.startDate) + 86_400_000 ? <Badge tone="brand">Joined Day {tripDay(trip.startDate, m.joinedAt)}</Badge> : null}
                    </p>
                    <p className="text-xs text-muted">
                      Paid {formatMoney(r.paid, currency)}, share {formatMoney(r.consumed, currency)}
                    </p>
                  </div>
                  <div className="text-right">
                    <Money amount={r.net} currency={currency} signed tone="auto" className="font-bold" />
                    <button type="button" onClick={() => setWhy(m.id)} className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-brand">
                      <HelpCircle className="size-3" /> Why?
                    </button>
                  </div>
                </div>
                {/* Diverging bar: owes to the left, is owed to the right. */}
                <div className="relative mt-2 h-1.5 rounded-full bg-surface-2" aria-hidden>
                  <span className="absolute top-0 left-1/2 h-full w-px bg-line" />
                  <span
                    className={cn('absolute top-0 h-full rounded-full', r.net >= 0 ? 'left-1/2 bg-owed' : 'right-1/2 bg-owes')}
                    style={{ width }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
        <p className="text-xs text-faint">Positive means the group owes them; negative means they owe the group. All balances add up to zero.</p>
      </div>

      <div className="space-y-4">
        <div className="flex items-end justify-between gap-2">
          <div>
            <h2 className="text-2xl font-extrabold">Settle up</h2>
            <p className="text-sm text-muted">
              {plan.transfers.length === 0
                ? 'Nothing to settle.'
                : `${plan.transfers.length} ${plan.transfers.length === 1 ? 'payment' : 'payments'} clears every debt${plan.method === 'optimal' ? ', the fewest possible' : ''}.`}
            </p>
          </div>
          {plan.transfers.length > 0 ? (
            <Button variant="secondary" size="sm" onClick={shareSettlement}>
              <Share2 className="size-4" /> Share
            </Button>
          ) : null}
        </div>

        {settled ? (
          <EmptyState
            className="card"
            icon={<BadgeCheck className="size-6" />}
            title="Everyone is settled"
            body="All balances are zero. New expenses will show up here."
          />
        ) : plan.transfers.length === 0 ? (
          <EmptyState className="card" icon={<HandCoins className="size-6" />} title="No balances yet" body="Add an expense and the settlement plan appears here." />
        ) : (
          <ul className="space-y-3">
            {plan.transfers.map((t) => {
              const mine = t.from === actor.uid || t.to === actor.uid;
              return (
                <li key={`${t.from}-${t.to}`} className={cn('card flex items-center gap-3 p-4', mine && 'border-brand/50')}>
                  <Avatar id={t.from} name={nameOf(t.from)} size={34} />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-1.5 font-semibold">
                      {nameOf(t.from)} <ArrowRight className="size-4 text-faint" aria-label="pays" /> {nameOf(t.to)}
                    </p>
                    <p className="font-display text-xl font-bold tabular">{formatMoney(t.amount, currency)}</p>
                  </div>
                  {t.from === actor.uid || t.to === actor.uid || isAdmin ? (
                    <Button size="sm" variant={t.from === actor.uid ? 'primary' : 'secondary'} onClick={() => setPay(t)}>
                      {t.from === actor.uid ? 'Pay' : 'Mark paid'}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}

        {payments.length > 0 ? (
          <div>
            <h3 className="mt-6 mb-2 text-sm font-semibold text-muted">Payments recorded</h3>
            <ul className="card divide-y divide-line">
              {payments.map((p) => (
                <li key={p.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                  <CheckCircle2 className="size-5 text-owed" aria-hidden />
                  <span className="flex-1">
                    {nameOf(p.from)} paid {nameOf(p.to)} <span className="font-semibold tabular">{formatMoney(p.amount, currency)}</span>
                    <span className="block text-xs text-faint">
                      {p.method.toUpperCase()}, {fmtDateTime(p.date)}
                    </span>
                  </span>
                  {p.createdBy === actor.uid || isAdmin ? (
                    <button
                      type="button"
                      className="grid size-8 place-items-center rounded-full text-muted hover:bg-surface-2"
                      aria-label="Undo this payment"
                      onClick={() => deletePayment(trip.id, p.id).catch((err) => toast.error(errorMessage(err)))}
                    >
                      <Undo2 className="size-4" />
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      <WhySheet memberId={why} onClose={() => setWhy(null)} />
      <PaySheet transfer={pay} onClose={() => setPay(null)} />
    </section>
  );
}

function WhySheet({ memberId, onClose }: { memberId: string | null; onClose: () => void }) {
  const { members, expenses, payments, currency, nameOf, ledger } = useTrip();
  const lines = useMemo(() => (memberId ? explainBalance(memberId, members, expenses, payments) : []), [memberId, members, expenses, payments]);
  const r = memberId ? ledger.get(memberId) : undefined;
  return (
    <Sheet open={memberId !== null} onClose={onClose} title={memberId ? `How ${nameOf(memberId) === 'You' ? 'your' : `${nameOf(memberId)}’s`} balance adds up` : ''} size="lg">
      <ul className="divide-y divide-line">
        {lines.map((l) => (
          <li key={`${l.kind}-${l.id}-${l.delta}`} className="flex items-start gap-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="font-medium">{l.label}</p>
              <p className="text-xs text-muted">
                {fmtDateTime(l.date)}
                {l.note ? `. ${l.note.replace(/Paid (\d+), own share (\d+)/, (_m, a, b) => `Paid ${formatMoney(Number(a), currency)}, own share ${formatMoney(Number(b), currency)}`)}` : ''}
              </p>
            </div>
            <Money amount={l.delta} currency={currency} signed tone={l.delta === 0 ? 'none' : 'auto'} className={cn('font-semibold', l.delta === 0 && 'text-faint')} />
          </li>
        ))}
      </ul>
      {r ? (
        <p className="mt-3 flex justify-between border-t-2 border-text pt-3 font-bold">
          <span>Balance</span>
          <Money amount={r.net} currency={currency} signed tone="auto" />
        </p>
      ) : null}
    </Sheet>
  );
}

function PaySheet({ transfer, onClose }: { transfer: Transfer | null; onClose: () => void }) {
  const { memberById, currency, trip, actor, nameOf } = useTrip();
  const [method, setMethod] = useState<'upi' | 'cash' | 'bank' | 'other'>('upi');
  const [busy, setBusy] = useState(false);
  const [showQr, setShowQr] = useState(false);
  if (!transfer) return <Sheet open={false} onClose={onClose} title="">{null}</Sheet>;

  const payee = memberById.get(transfer.to);
  const upi =
    payee?.upiId && currency === 'INR'
      ? `upi://pay?pa=${encodeURIComponent(payee.upiId)}&pn=${encodeURIComponent(payee.name)}&am=${toDecimalString(transfer.amount, currency)}&cu=INR&tn=${encodeURIComponent(`TripSplit ${trip.name}`.slice(0, 50))}`
      : null;

  async function markPaid() {
    if (!transfer) return;
    setBusy(true);
    try {
      await recordPayment(
        trip.id,
        actor,
        { from: transfer.from, to: transfer.to, amount: transfer.amount, method, note: '' },
        `recorded ${nameOf(transfer.from) === 'You' ? actor.name : nameOf(transfer.from)} paying ${memberById.get(transfer.to)?.name} ${formatMoney(transfer.amount, currency)}`,
      );
      toast.success('Payment recorded. Balances are updated for everyone.');
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={`${nameOf(transfer.from)} → ${nameOf(transfer.to)}`}
      description={`${formatMoney(transfer.amount, currency)} settles this debt.`}
      footer={
        <div className="flex gap-2 pb-1">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button className="flex-1" loading={busy} onClick={markPaid}>
            <CheckCircle2 className="size-4" /> Mark as paid
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {upi && transfer.from === actor.uid ? (
          <div className="rounded-2xl bg-surface-2 p-4">
            <p className="font-semibold">Pay {payee?.name} by UPI</p>
            <p className="text-sm text-muted">{payee?.upiId}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <a href={upi} className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 font-semibold text-on-primary">
                Open UPI app
              </a>
              <Button variant="secondary" onClick={() => setShowQr((q) => !q)}>
                <QrCode className="size-4" /> {showQr ? 'Hide QR' : 'Show QR'}
              </Button>
            </div>
            {showQr ? (
              <div className="mt-4 inline-block rounded-xl bg-white p-3">
                <QRCodeSVG value={upi} size={176} aria-label={`UPI QR code to pay ${payee?.name}`} />
              </div>
            ) : null}
          </div>
        ) : payee && !payee.upiId && currency === 'INR' ? (
          <p className="text-sm text-muted">{payee.name} has not added a UPI ID yet. They can add it on the People tab.</p>
        ) : null}
        <fieldset>
          <legend className="label">Paid with</legend>
          <div className="flex flex-wrap gap-2">
            {(['upi', 'cash', 'bank', 'other'] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={method === m}
                onClick={() => setMethod(m)}
                className={cn(
                  'rounded-full border px-3 py-1.5 text-sm font-medium',
                  method === m ? 'border-primary bg-primary text-on-primary' : 'border-line hover:bg-surface-2',
                )}
              >
                {m === 'upi' ? 'UPI' : m === 'bank' ? 'Bank transfer' : m[0].toUpperCase() + m.slice(1)}
              </button>
            ))}
          </div>
        </fieldset>
      </div>
    </Sheet>
  );
}
