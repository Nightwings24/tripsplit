import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Camera, Check, Info, Lock, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import {
  CATEGORIES,
  PERCENT_TOTAL,
  SUPPORTED_CURRENCIES,
  computeShares,
  convertMinor,
  exclusionReason,
  formatMoney,
  minorExponent,
  parseAmount,
  toDecimalString,
  validateWeights,
  type Category,
  type Expense,
  type SplitType,
} from '@/domain';
import { Button } from '@/components/ui/Button';
import { Avatar, Chip, Field, Segmented } from '@/components/ui/misc';
import { Sheet } from '@/components/ui/Sheet';
import { CATEGORY_META } from '@/components/ui/meta';
import { useTrip } from '@/features/trip/TripContext';
import { aiEnabled, AiUnavailableError, scanReceipt } from '@/services/ai';
import { fetchRate } from '@/services/external';
import { addExpense, ConflictError, saveExpense, type ExpenseInput } from '@/services/tripService';
import type { TripExpense } from '@/services/models';
import { cn, errorMessage, fromDateInput, fromLocalInput, toLocalInput, tripDay } from '@/lib/utils';

export type ExpenseSheetState = { mode: 'new'; preset?: Partial<ExpenseInput> } | { mode: 'edit'; expense: TripExpense } | null;

const SPLITS: Array<{ value: SplitType; label: string; title: string }> = [
  { value: 'equal', label: 'Equal', title: 'Split equally' },
  { value: 'exact', label: 'Exact', title: 'Exact amount per person' },
  { value: 'percent', label: '%', title: 'Percentage per person' },
  { value: 'shares', label: 'Shares', title: 'Shares per person, e.g. 2 for a couple' },
];

export function ExpenseSheet({ state, onClose }: { state: ExpenseSheetState; onClose: () => void }) {
  const { trip, actor, members, stops, isAdmin, currency: base, nameOf, expenses } = useTrip();
  const editing = state?.mode === 'edit' ? state.expense : null;

  const [amountText, setAmountText] = useState('');
  const [currency, setCurrency] = useState(base);
  const [rateText, setRateText] = useState('1');
  const [rateState, setRateState] = useState<'idle' | 'loading' | 'failed'>('idle');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<Category>('food');
  const [paidBy, setPaidBy] = useState(actor.uid);
  // Exact timestamp. The input only shows minutes, so we keep full precision
  // unless the user edits it: an expense added the minute someone joins must
  // still count as after their join time.
  const [dateMs, setDateMs] = useState(0);
  const [dateTouched, setDateTouched] = useState(false);
  const [dateIsNow, setDateIsNow] = useState(false);
  const [splitType, setSplitType] = useState<SplitType>('equal');
  const [mode, setMode] = useState<Expense['participantMode']>('everyone');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [includes, setIncludes] = useState<Set<string>>(new Set());
  const [weightText, setWeightText] = useState<Record<string, string>>({});
  const [isFixed, setIsFixed] = useState(false);
  const [stopId, setStopId] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Reset the form whenever the sheet opens.
  useEffect(() => {
    if (!state) return;
    setError(null);
    setBusy(false);
    if (state.mode === 'edit') {
      const e = state.expense;
      const cur = e.original?.currency ?? base;
      const amount = e.original?.amount ?? e.amount;
      setAmountText(toDecimalString(amount, cur));
      setCurrency(cur);
      setRateText(String(e.original?.rate ?? 1));
      setTitle(e.title);
      setCategory(e.category);
      setPaidBy(e.paidBy);
      setDateMs(e.date);
      setDateTouched(false);
      setDateIsNow(false);
      setSplitType(e.splitType);
      setMode(e.participantMode);
      setSelected(new Set(e.participants));
      setIncludes(new Set(e.explicitIncludes ?? []));
      setWeightText(weightsToText(e.splitType, e.weights ?? {}, cur));
      setIsFixed(Boolean(e.isFixed));
      setStopId(e.stopId ?? null);
      setNotes(e.notes ?? '');
      setMore(Boolean(e.isFixed || e.stopId || e.notes || e.original));
    } else {
      const p = state.preset ?? {};
      setAmountText(p.amount ? toDecimalString(p.amount, base) : '');
      setCurrency(base);
      setRateText('1');
      setTitle(p.title ?? '');
      setCategory(p.category ?? 'food');
      setPaidBy(p.paidBy ?? actor.uid);
      const now = Date.now();
      const clamped = Math.min(Math.max(now, trip.startDate), trip.endDate + 86_399_000);
      setDateMs(p.date ?? clamped);
      setDateTouched(false);
      setDateIsNow(!p.date && clamped === now);
      setSplitType('equal');
      setMode('everyone');
      setSelected(new Set());
      setIncludes(new Set());
      setWeightText({});
      setIsFixed(Boolean(p.isFixed));
      setStopId(p.stopId ?? currentStopId(stops, now));
      setNotes('');
      setMore(Boolean(p.isFixed));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  // Exchange rate for foreign-currency expenses (free API; user can override).
  useEffect(() => {
    if (!state || currency === base) {
      setRateText('1');
      return;
    }
    if (editing?.original?.currency === currency) return;
    let alive = true;
    setRateState('loading');
    fetchRate(currency, base).then((r) => {
      if (!alive) return;
      if (r) {
        setRateText(String(Number(r.toFixed(6))));
        setRateState('idle');
      } else setRateState('failed');
    });
    return () => {
      alive = false;
    };
  }, [currency, base, state, editing]);

  const date = dateMs;
  const originalAmount = parseAmount(amountText, currency);
  const rate = Number(rateText);
  const baseAmount =
    originalAmount === null ? null : currency === base ? originalAmount : rate > 0 ? convertMinor(originalAmount, currency, base, rate) : null;

  // Who is on the trip at the expense date, and who is not (late joiners / early leavers).
  const eligibility = useMemo(
    () => new Map(members.map((m) => [m.id, exclusionReason(m, date)])),
    [members, date],
  );
  const effectiveSet = useMemo(() => {
    const set = new Set<string>();
    for (const m of members) {
      const eligible = eligibility.get(m.id) === null;
      const chosen = mode === 'everyone' ? eligible : selected.has(m.id) && eligible;
      if (chosen || includes.has(m.id)) set.add(m.id);
    }
    return set;
  }, [members, eligibility, mode, selected, includes]);

  function toggle(id: string) {
    const eligible = eligibility.get(id) === null;
    if (!eligible) {
      if (!isAdmin) {
        toast.info('Only a trip admin can charge someone for an expense from when they were not on the trip.');
        return;
      }
      setIncludes((s) => toggled(s, id));
      return;
    }
    const next = new Set(effectiveSet);
    for (const x of includes) next.delete(x);
    setSelected(toggled(next, id));
    setMode('selected');
  }

  const participants = [...effectiveSet];
  const weights = useMemo(() => {
    const out: Record<string, number> = {};
    for (const id of participants) {
      const raw = (weightText[id] ?? '').trim();
      if (splitType === 'exact') out[id] = raw ? (parseAmount(raw, currency) ?? (Number(raw) === 0 ? 0 : -1)) : 0;
      else if (splitType === 'percent') out[id] = raw ? Math.round(Number(raw) * 100) : 0;
      else if (splitType === 'shares') out[id] = raw === '' ? 1 : Number(raw);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weightText, splitType, currency, participants.join()]);

  const validation = validateWeights(splitType, originalAmount ?? 0, participants, weights);

  // Live preview of who pays what: the same deterministic engine as balances.
  const preview = useMemo(() => {
    if (baseAmount === null || !validation.ok) return null;
    try {
      return computeShares(
        {
          id: editing?.id ?? 'preview',
          title,
          amount: baseAmount,
          category,
          date,
          paidBy,
          splitType,
          participantMode: 'selected',
          participants,
          weights,
          explicitIncludes: [...includes],
        },
        members,
      ).shares;
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseAmount, validation.ok, splitType, participants.join(), JSON.stringify(weights), paidBy, date, members, includes]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (originalAmount === null) return setError('Enter an amount greater than zero.');
    if (baseAmount === null || baseAmount <= 0) return setError('Enter a valid exchange rate.');
    if (!title.trim()) return setError('Add a short title, like “Dinner” or “Hotel”.');
    if (!validation.ok) return setError(validation.message ?? 'Check the split.');
    setError(null);
    setBusy(true);
    const savedDate = dateIsNow && !dateTouched ? Math.max(date, Date.now()) : date;
    const input: ExpenseInput = {
      title,
      amount: baseAmount,
      category,
      date: savedDate,
      paidBy,
      splitType,
      participantMode: mode,
      participants: mode === 'everyone' ? [] : [...selected].filter((id) => eligibility.get(id) === null),
      weights: splitType === 'equal' ? {} : weights,
      explicitIncludes: [...includes],
      isFixed,
      stopId,
      original: currency === base ? null : { currency, amount: originalAmount, rate },
      notes,
    };
    try {
      if (state?.mode === 'edit') {
        await saveExpense(trip.id, state.expense.id, actor, state.expense.version, input);
        toast.success('Expense saved.');
      } else {
        await addExpense(trip.id, actor, input);
        toast.success(`Added ${formatMoney(baseAmount, base)} for ${title.trim()}.`);
      }
      onClose();
    } catch (err) {
      setError(
        err instanceof ConflictError
          ? 'Someone else edited this expense while you had it open. Close it and open it again to see their changes.'
          : errorMessage(err),
      );
      setBusy(false);
    }
  }

  async function onScan(file: File | undefined) {
    if (!file) return;
    setScanning(true);
    try {
      const r = await scanReceipt(file);
      if (r.title) setTitle(r.title);
      setCategory(r.category);
      const cur = r.currency && (SUPPORTED_CURRENCIES as readonly string[]).includes(r.currency) ? r.currency : currency;
      setCurrency(cur);
      if (r.total) setAmountText(r.total);
      if (r.date) {
        const d = fromDateInput(r.date);
        if (d) {
          setDateMs(d + 12 * 3_600_000);
          setDateTouched(true);
        }
      }
      toast.success('Filled from the receipt. Check the details before saving.');
    } catch (err) {
      toast.error(err instanceof AiUnavailableError ? err.message : 'Could not read that receipt.');
    } finally {
      setScanning(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  const duplicate =
    state?.mode === 'new' && baseAmount
      ? expenses.find((x) => x.amount === baseAmount && Math.abs(x.date - date) < 3 * 3_600_000)
      : undefined;

  return (
    <Sheet
      open={state !== null}
      onClose={onClose}
      title={state?.mode === 'edit' ? 'Edit expense' : 'Add expense'}
      size="lg"
      footer={
        <div className="flex items-center gap-3 pb-1">
          <p className="min-w-0 flex-1 truncate text-sm text-muted" aria-live="polite">
            {baseAmount && participants.length
              ? `${formatMoney(baseAmount, base)} split among ${participants.length} ${participants.length === 1 ? 'person' : 'people'}`
              : 'Amount, title, and who it is for'}
          </p>
          <Button type="submit" form="expense-form" size="lg" loading={busy}>
            <Check className="size-5" /> {state?.mode === 'edit' ? 'Save' : 'Add'}
          </Button>
        </div>
      }
    >
      <form id="expense-form" onSubmit={submit} noValidate className="space-y-5 pt-1">
        {/* Amount first: the fastest path is amount, title, Add. */}
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <label htmlFor="exp-amount" className="label">
              Amount
            </label>
            <input
              id="exp-amount"
              className="field h-16 font-display text-4xl font-bold tabular"
              inputMode="decimal"
              autoComplete="off"
              placeholder={minorExponent(currency) ? '0.00' : '0'}
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
              autoFocus={state?.mode === 'new'}
              aria-invalid={amountText !== '' && originalAmount === null}
            />
          </div>
          <div>
            <label htmlFor="exp-currency" className="sr-only">
              Currency
            </label>
            <select id="exp-currency" className="field h-16 w-24 font-semibold" value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {SUPPORTED_CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
          {aiEnabled ? (
            <>
              <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => onScan(e.target.files?.[0])} />
              <Button
                variant="secondary"
                className="h-16 w-16 flex-col gap-0.5 px-0 text-[11px]"
                onClick={() => fileRef.current?.click()}
                loading={scanning}
                aria-label="Scan a receipt with AI"
                title="Scan a receipt"
              >
                {!scanning ? <Camera className="size-5" /> : null}
                Scan
              </Button>
            </>
          ) : null}
        </div>
        {currency !== base ? (
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-surface-2 px-3 py-2 text-sm">
            <span>1 {currency} =</span>
            <input
              aria-label={`Exchange rate to ${base}`}
              className="w-24 rounded-lg border border-line bg-surface px-2 py-1 tabular"
              inputMode="decimal"
              value={rateText}
              onChange={(e) => setRateText(e.target.value)}
            />
            <span>{base}</span>
            <span className="ml-auto font-semibold">
              {rateState === 'loading' ? 'Getting today’s rate…' : baseAmount ? `= ${formatMoney(baseAmount, base)}` : ''}
            </span>
            {rateState === 'failed' ? <span className="w-full text-warn">Could not fetch today’s rate. Type the rate you paid.</span> : null}
          </div>
        ) : null}

        <Field label="What was it for?" htmlFor="exp-title">
          <input id="exp-title" className="field" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Dinner at Chokhi Dhani" maxLength={120} />
        </Field>

        <fieldset>
          <legend className="label">Category</legend>
          <div className="flex flex-wrap gap-2">
            {CATEGORIES.map((c) => {
              const m = CATEGORY_META[c];
              return (
                <Chip key={c} selected={category === c} onClick={() => setCategory(c)}>
                  <m.icon className="size-4" aria-hidden /> {m.label}
                </Chip>
              );
            })}
          </div>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Paid by" htmlFor="exp-paidby">
            <select id="exp-paidby" className="field" value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id === actor.uid ? `You (${m.name})` : m.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="When" htmlFor="exp-date" hint={`Day ${tripDay(trip.startDate, date)} of the trip`}>
            <input
              id="exp-date"
              type="datetime-local"
              className="field"
              value={toLocalInput(dateMs)}
              onChange={(e) => {
                const t = fromLocalInput(e.target.value);
                if (t !== null) {
                  setDateMs(t);
                  setDateTouched(true);
                }
              }}
            />
          </Field>
        </div>

        <fieldset>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <legend className="label mb-0">Split between</legend>
            <Segmented label="Split type" value={splitType} onChange={setSplitType} options={SPLITS} />
          </div>
          {mode === 'everyone' ? (
            <p className="mb-2 text-sm text-muted">Everyone on the trip at this date. Tap a person to change.</p>
          ) : null}
          <ul className="divide-y divide-line rounded-2xl border border-line">
            {members.map((m) => {
              const reason = eligibility.get(m.id);
              const on = effectiveSet.has(m.id);
              const override = includes.has(m.id);
              const share = preview?.get(m.id);
              return (
                <li key={m.id} className={cn('flex items-center gap-3 px-3 py-2.5', !on && 'bg-surface-2/40')}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    onClick={() => toggle(m.id)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <span
                      className={cn(
                        'grid size-5 shrink-0 place-items-center rounded-md border-2 transition',
                        on ? 'border-primary bg-primary text-on-primary' : 'border-line',
                      )}
                      aria-hidden
                    >
                      {on ? <Check className="size-3.5" strokeWidth={3} /> : null}
                    </span>
                    <Avatar id={m.id} name={m.name} size={30} muted={!!reason && !override} />
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{nameOf(m.id)}</span>
                      {reason ? (
                        <span className={cn('flex items-center gap-1 text-xs', override ? 'text-brand' : 'text-faint')}>
                          {override ? <Info className="size-3" /> : <Lock className="size-3" />}
                          {reason === 'not-joined-yet'
                            ? `Joined Day ${tripDay(trip.startDate, m.joinedAt)}`
                            : `Left Day ${tripDay(trip.startDate, m.leftAt!)}`}
                          {override ? ', included by admin' : isAdmin ? ', tap to include' : ''}
                        </span>
                      ) : null}
                    </span>
                  </button>
                  {on && splitType !== 'equal' ? (
                    <div className="flex items-center gap-1">
                      <input
                        aria-label={`${splitType === 'exact' ? 'Amount' : splitType === 'percent' ? 'Percent' : 'Shares'} for ${m.name}`}
                        className="w-24 rounded-lg border border-line bg-surface px-2 py-1.5 text-right tabular"
                        inputMode="decimal"
                        placeholder={splitType === 'shares' ? '1' : '0'}
                        value={weightText[m.id] ?? ''}
                        onChange={(e) => setWeightText((w) => ({ ...w, [m.id]: e.target.value }))}
                      />
                      <span className="w-6 text-sm text-muted">{splitType === 'percent' ? '%' : splitType === 'shares' ? '×' : ''}</span>
                    </div>
                  ) : null}
                  {on && share !== undefined ? (
                    <span className="w-20 text-right text-sm font-semibold tabular">{formatMoney(share, base)}</span>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {!validation.ok && amountText && participants.length > 0 && splitType !== 'equal' ? (
            <p className="mt-2 text-sm text-warn" role="status">
              {validation.message}{' '}
              {splitType === 'exact' && originalAmount
                ? `${formatMoney(Math.abs(validation.remaining), currency)} ${validation.remaining > 0 ? 'left to assign' : 'too much'}.`
                : splitType === 'percent'
                  ? `${(Math.abs(validation.remaining) / 100).toFixed(2)}% ${validation.remaining > 0 ? 'left' : 'too much'}.`
                  : ''}
            </p>
          ) : null}
          {preview && splitType === 'equal' && baseAmount && participants.length > 1 && baseAmount % participants.length !== 0 ? (
            <p className="mt-2 text-xs text-faint">Doesn’t divide evenly: the extra paise go to some people so the total stays exact.</p>
          ) : null}
        </fieldset>

        {more ? (
          <div className="space-y-4">
            <label className="flex items-start gap-3 rounded-2xl border border-line p-3">
              <input type="checkbox" className="mt-1 size-4 accent-[var(--primary)]" checked={isFixed} onChange={(e) => setIsFixed(e.target.checked)} />
              <span>
                <span className="block font-medium">Pre-booked or fixed cost</span>
                <span className="block text-sm text-muted">Hotel, tickets, rentals paid up front for a set list of people.</span>
              </span>
            </label>
            <Field label="At stop" htmlFor="exp-stop">
              <select id="exp-stop" className="field" value={stopId ?? ''} onChange={(e) => setStopId(e.target.value || null)}>
                <option value="">Not linked to a stop</option>
                {stops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Notes" htmlFor="exp-notes">
              <textarea id="exp-notes" className="field min-h-16" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
            </Field>
          </div>
        ) : (
          <button type="button" className="text-sm font-semibold text-brand" onClick={() => setMore(true)}>
            More options: fixed cost, stop, notes
          </button>
        )}

        {duplicate && !error ? (
          <p className="flex items-start gap-2 rounded-xl bg-warn-soft px-3 py-2 text-sm text-warn" role="status">
            <Sparkles className="mt-0.5 size-4 shrink-0" />
            Looks similar to “{duplicate.title}” added by {nameOf(duplicate.createdBy)}. Make sure it isn’t a duplicate.
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="rounded-xl bg-owes-soft px-3 py-2 text-sm text-owes">
            {error}
          </p>
        ) : null}
      </form>
    </Sheet>
  );
}

function toggled(set: Set<string>, id: string): Set<string> {
  const next = new Set(set);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

function weightsToText(type: SplitType, weights: Record<string, number>, currency: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [id, w] of Object.entries(weights)) {
    if (type === 'exact') out[id] = toDecimalString(w, currency);
    else if (type === 'percent') out[id] = String(w / (PERCENT_TOTAL / 100));
    else if (type === 'shares') out[id] = String(w);
  }
  return out;
}

/** The stop the group is probably at right now, for linking new expenses. */
function currentStopId(stops: ReadonlyArray<{ id: string; arriveAt: number | null; departAt: number | null }>, now: number): string | null {
  const at = stops.find((s) => (s.arriveAt ?? -Infinity) <= now && now <= (s.departAt ?? Infinity) && (s.arriveAt || s.departAt));
  return at?.id ?? null;
}
