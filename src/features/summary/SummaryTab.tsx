import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { ArrowRight, Download, Lock, Printer, RefreshCw, Share2, Sparkles, Trophy } from 'lucide-react';
import { toast } from 'sonner';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { analyzeTrip, balanceTimeline, formatMoney, minorExponent } from '@/domain';
import { Button } from '@/components/ui/Button';
import { Avatar, Badge, EmptyState, Money } from '@/components/ui/misc';
import { ConfirmSheet } from '@/components/ui/Sheet';
import { CATEGORY_META } from '@/components/ui/meta';
import { useTrip } from '@/features/trip/TripContext';
import { aiEnabled, AiUnavailableError, generateTripRecap } from '@/services/ai';
import { setTripStatus } from '@/services/tripService';
import { errorMessage, fmtDate, hueFor, tripDay } from '@/lib/utils';
import { downloadExpensesCsv, settlementText, shareText } from './exports';

/** End-of-trip analysis (requirement 4.5). Also available live while the trip runs. */
export default function SummaryTab() {
  const { trip, members, expenses, payments, stops, currency, plan, nameOf, isAdmin, isClosed, actor } = useTrip();
  const [confirm, setConfirm] = useState(false);
  const [recap, setRecap] = useState<string | null>(null);
  const [recapState, setRecapState] = useState<'idle' | 'loading'>('idle');

  const a = useMemo(() => analyzeTrip(members, expenses, payments, { tripEnd: trip.endDate + 86_399_000 }), [members, expenses, payments, trip.endDate]);
  const exp = minorExponent(currency);
  const major = useCallback((v: number) => v / 10 ** exp, [exp]);
  const money = (v: number) => formatMoney(v, currency);
  const compact = (v: number) => formatMoney(v * 10 ** exp, currency, { compact: true });

  const categoryData = a.byCategory.map((c) => ({ name: CATEGORY_META[c.category].label, value: major(c.amount), color: CATEGORY_META[c.category].color }));
  const dayData = useMemo(() => {
    const byKey = new Map(a.byDay.map((d) => [d.day, d]));
    const first = Math.min(trip.startDate, ...expenses.map((e) => e.date));
    const last = Math.max(trip.endDate, ...expenses.map((e) => e.date));
    const out: Array<Record<string, number | string>> = [];
    for (let t = new Date(first).setHours(0, 0, 0, 0); t <= last; t += 86_400_000) {
      const d = new Date(t);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const row: Record<string, number | string> = { day: `Day ${tripDay(trip.startDate, t)}`, label: fmtDate(t) };
      const entry = byKey.get(key);
      for (const c of a.byCategory) row[c.category] = major(entry?.byCategory[c.category] ?? 0);
      row.total = major(entry?.amount ?? 0);
      out.push(row);
    }
    return out;
  }, [a, trip, expenses, major]);
  const personData = a.perPerson.map((p) => ({ name: nameOf(p.id), Paid: major(p.paid), Share: major(p.consumed) }));
  const timeline = useMemo(() => {
    const pts = balanceTimeline(members, expenses, payments);
    return pts.map((p) => ({ t: fmtDate(p.t), ...Object.fromEntries(Object.entries(p.balances).map(([id, v]) => [id, major(v)])) }));
  }, [members, expenses, payments, major]);

  const topSpender = [...a.perPerson].sort((x, y) => y.consumed - x.consumed)[0];
  const topPayer = [...a.perPerson].sort((x, y) => y.paid - x.paid)[0];
  const days = Math.max(1, tripDay(trip.startDate, trip.endDate));

  async function close() {
    try {
      await setTripStatus(trip.id, actor, 'closed');
      toast.success('Trip closed. Here is the final settlement.');
    } catch (err) {
      toast.error(errorMessage(err));
    }
    setConfirm(false);
  }

  async function makeRecap() {
    setRecapState('loading');
    const facts = [
      `Trip: ${trip.name}, ${days} days, route ${stops.map((s) => s.name).join(' to ')}.`,
      `People: ${members.map((m) => m.name).join(', ')}.`,
      `Total spent: ${money(a.total)} across ${a.expenseCount} expenses.`,
      `Biggest category: ${categoryData[0]?.name ?? 'none'}.`,
      a.largestExpense ? `Biggest single expense: ${a.largestExpense.title} (${money(a.largestExpense.amount)}).` : '',
      topPayer ? `Paid the most up front: ${members.find((m) => m.id === topPayer.id)?.name}.` : '',
      `Settlement needs ${plan.transfers.length} payments.`,
    ].join('\n');
    try {
      setRecap(await generateTripRecap(facts));
    } catch (err) {
      toast.error(err instanceof AiUnavailableError ? err.message : 'Could not write a recap.');
    } finally {
      setRecapState('idle');
    }
  }

  async function share() {
    const r = await shareText(trip.name, settlementText(trip.name, plan.transfers, nameOf, currency));
    if (r === 'copied') toast.success('Settlement copied.');
  }

  if (expenses.length === 0) {
    return (
      <EmptyState
        className="card"
        icon={<Trophy className="size-6" />}
        title="No spending to analyse yet"
        body="Charts for categories, days and who paid what appear here once the group adds expenses."
      />
    );
  }

  const sorted = [...categoryData].sort((x, y) => y.value - x.value);

  return (
    <section aria-labelledby="sum-heading" className="space-y-6 print:space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="sum-heading" className="text-2xl font-extrabold">
            {isClosed ? 'Final summary' : 'Summary so far'}
          </h2>
          <p className="text-sm text-muted">
            {isClosed ? 'The trip is closed. These numbers are final.' : 'Live numbers. Close the trip to lock them and settle up.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <Button variant="secondary" size="sm" onClick={() => window.print()}>
            <Printer className="size-4" /> Print / PDF
          </Button>
          <Button variant="secondary" size="sm" onClick={() => downloadExpensesCsv(trip, members, expenses, stops)}>
            <Download className="size-4" /> CSV
          </Button>
          {isAdmin && !isClosed ? (
            <Button size="sm" onClick={() => setConfirm(true)}>
              <Lock className="size-4" /> Close trip and settle
            </Button>
          ) : null}
        </div>
      </div>

      {/* Headline numbers */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Total trip cost" value={money(a.total)} />
        <Stat label="Per person (average)" value={money(Math.round(a.total / Math.max(1, members.length)))} />
        <Stat label="Per day" value={money(Math.round(a.total / days))} />
        <Stat label="Expenses" value={String(a.expenseCount)} />
      </div>

      {/* Settlement first: it's what people came for. */}
      <div className="card p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-lg font-bold">Who pays whom</h3>
          {plan.transfers.length ? (
            <Button variant="ghost" size="sm" onClick={share} className="print:hidden">
              <Share2 className="size-4" /> Share
            </Button>
          ) : null}
        </div>
        {plan.transfers.length === 0 ? (
          <p className="text-muted">Everyone is square. Nothing to pay.</p>
        ) : (
          <>
            <ul className="space-y-2">
              {plan.transfers.map((t) => (
                <li key={`${t.from}-${t.to}`} className="flex items-center gap-3 rounded-xl bg-surface-2 px-4 py-3">
                  <Avatar id={t.from} name={nameOf(t.from)} size={30} />
                  <span className="flex-1 font-semibold">
                    {nameOf(t.from)} <ArrowRight className="mx-1 inline size-4 text-faint" aria-label="pays" /> {nameOf(t.to)}
                  </span>
                  <span className="font-display text-lg font-bold tabular">{money(t.amount)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-sm text-muted">
              {plan.transfers.length} {plan.transfers.length === 1 ? 'payment' : 'payments'}
              {plan.method === 'optimal' ? ', proven to be the fewest possible' : ''}. Circular debts are cancelled out first.
            </p>
          </>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <ChartCard title="Spending by category" description={sorted.map((c) => `${c.name} ${compact(c.value)}`).join(', ')}>
          <div className="flex flex-col items-center gap-4 sm:flex-row">
            <div className="h-56 w-full sm:w-1/2">
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={sorted} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="95%" paddingAngle={2} stroke="none">
                    {sorted.map((c) => (
                      <Cell key={c.name} fill={c.color} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v) => compact(Number(v))} contentStyle={tooltipStyle} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <ul className="w-full space-y-2 sm:w-1/2">
              {sorted.map((c) => (
                <li key={c.name} className="flex items-center gap-2 text-sm">
                  <span className="size-3 rounded-sm" style={{ background: c.color }} aria-hidden />
                  <span className="flex-1">{c.name}</span>
                  <span className="font-semibold tabular">{compact(c.value)}</span>
                  <span className="w-10 text-right text-faint tabular">{Math.round((c.value / major(a.total)) * 100)}%</span>
                </li>
              ))}
            </ul>
          </div>
        </ChartCard>

        <ChartCard title="Spending by day" description="Stacked by category for each day of the trip.">
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={dayData} margin={{ left: 0, right: 8, top: 8 }}>
                <CartesianGrid vertical={false} stroke="var(--line)" />
                <XAxis dataKey="day" tickLine={false} axisLine={false} fontSize={12} stroke="var(--muted)" />
                <YAxis tickFormatter={(v) => compact(Number(v))} tickLine={false} axisLine={false} fontSize={12} width={64} stroke="var(--muted)" />
                <Tooltip formatter={(v, n) => [compact(Number(v)), CATEGORY_META[n as keyof typeof CATEGORY_META]?.label ?? n]} labelFormatter={(l, p) => `${l}, ${p?.[0]?.payload?.label ?? ''}`} contentStyle={tooltipStyle} cursor={{ fill: 'var(--surface-2)' }} />
                {a.byCategory.map((c, i) => (
                  <Bar key={c.category} dataKey={c.category} stackId="d" fill={CATEGORY_META[c.category].color} radius={i === a.byCategory.length - 1 ? [6, 6, 0, 0] : 0} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard title="Paid vs share" description="What each person paid up front compared with what they actually consumed.">
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={personData} margin={{ left: 0, right: 8, top: 8 }}>
                <CartesianGrid vertical={false} stroke="var(--line)" />
                <XAxis dataKey="name" tickLine={false} axisLine={false} fontSize={12} stroke="var(--muted)" />
                <YAxis tickFormatter={(v) => compact(Number(v))} tickLine={false} axisLine={false} fontSize={12} width={64} stroke="var(--muted)" />
                <Tooltip formatter={(v) => compact(Number(v))} contentStyle={tooltipStyle} cursor={{ fill: 'var(--surface-2)' }} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 13 }} />
                <Bar dataKey="Paid" fill="var(--brand)" radius={[6, 6, 0, 0]} />
                <Bar dataKey="Share" fill="var(--accent)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard title="Balances over the trip" description="Each person's running balance after every expense and payment.">
          <div className="h-64">
            <ResponsiveContainer>
              <LineChart data={timeline} margin={{ left: 0, right: 8, top: 8 }}>
                <CartesianGrid vertical={false} stroke="var(--line)" />
                <XAxis dataKey="t" tickLine={false} axisLine={false} fontSize={12} stroke="var(--muted)" minTickGap={24} />
                <YAxis tickFormatter={(v) => compact(Number(v))} tickLine={false} axisLine={false} fontSize={12} width={64} stroke="var(--muted)" />
                <Tooltip formatter={(v, id) => [compact(Number(v)), nameOf(String(id))]} contentStyle={tooltipStyle} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 13 }} formatter={(id) => nameOf(String(id))} />
                {members.map((m) => (
                  <Line key={m.id} type="stepAfter" dataKey={m.id} name={m.id} stroke={`hsl(${hueFor(m.id)} 60% 50%)`} strokeWidth={2.5} dot={false} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      </div>

      {/* Per-person table: required "per-person spend" and "paid vs consumed". */}
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[520px] text-left text-sm">
          <caption className="px-5 pt-4 text-left text-lg font-bold">Per person</caption>
          <thead>
            <tr className="border-b border-line text-muted">
              <th scope="col" className="px-5 py-3 font-semibold">Person</th>
              <th scope="col" className="px-3 py-3 text-right font-semibold">Paid</th>
              <th scope="col" className="px-3 py-3 text-right font-semibold">Share</th>
              <th scope="col" className="px-3 py-3 text-right font-semibold">Settled</th>
              <th scope="col" className="px-5 py-3 text-right font-semibold">Balance</th>
            </tr>
          </thead>
          <tbody>
            {a.perPerson.map((p) => {
              const m = members.find((x) => x.id === p.id);
              return (
                <tr key={p.id} className="border-b border-line last:border-0">
                  <th scope="row" className="px-5 py-3 font-semibold">
                    <span className="flex items-center gap-2">
                      <Avatar id={p.id} name={m?.name ?? '?'} size={26} />
                      {nameOf(p.id)}
                      {p.id === topSpender?.id && p.consumed > 0 ? <Badge tone="warn">Spent most</Badge> : null}
                    </span>
                  </th>
                  <td className="px-3 py-3 text-right tabular">{money(p.paid)}</td>
                  <td className="px-3 py-3 text-right tabular">{money(p.consumed)}</td>
                  <td className="px-3 py-3 text-right text-muted tabular">{p.sent || p.received ? money(p.sent - p.received) : '—'}</td>
                  <td className="px-5 py-3 text-right font-bold">
                    <Money amount={p.net} currency={currency} signed tone="auto" />
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-line font-bold">
              <th scope="row" className="px-5 py-3">Total</th>
              <td className="px-3 py-3 text-right tabular">{money(a.perPerson.reduce((s, p) => s + p.paid, 0))}</td>
              <td className="px-3 py-3 text-right tabular">{money(a.perPerson.reduce((s, p) => s + p.consumed, 0))}</td>
              <td className="px-3 py-3 text-right text-muted">—</td>
              <td className="px-5 py-3 text-right tabular">{money(0)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Category breakdown per person */}
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[520px] text-left text-sm">
          <caption className="px-5 pt-4 text-left text-lg font-bold">Who spent on what</caption>
          <thead>
            <tr className="border-b border-line text-muted">
              <th scope="col" className="px-5 py-3 font-semibold">Person</th>
              {a.byCategory.map((c) => (
                <th key={c.category} scope="col" className="px-3 py-3 text-right font-semibold">
                  {CATEGORY_META[c.category].label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.id} className="border-b border-line last:border-0">
                <th scope="row" className="px-5 py-3 font-semibold">{nameOf(m.id)}</th>
                {a.byCategory.map((c) => (
                  <td key={c.category} className="px-3 py-3 text-right tabular">
                    {a.consumptionByCategory[m.id]?.[c.category] ? money(a.consumptionByCategory[m.id][c.category]!) : '—'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {aiEnabled ? (
        <div className="card p-5 print:hidden">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 text-lg font-bold">
                <Sparkles className="size-5 text-brand" /> Trip recap
              </h3>
              <p className="text-sm text-muted">A short story of the trip for the group chat, written by Gemini from the numbers above.</p>
            </div>
            <Button variant="secondary" onClick={makeRecap} loading={recapState === 'loading'}>
              {recap ? <RefreshCw className="size-4" /> : null}
              {recap ? 'Rewrite' : 'Write recap'}
            </Button>
          </div>
          {recap ? (
            <div className="mt-4 rounded-xl bg-surface-2 p-4">
              <p className="text-[15px] whitespace-pre-line">{recap}</p>
              <button
                type="button"
                className="mt-2 text-sm font-semibold text-brand"
                onClick={async () => {
                  const r = await shareText(trip.name, recap);
                  if (r === 'copied') toast.success('Recap copied.');
                }}
              >
                Share recap
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <ConfirmSheet
        open={confirm}
        title="Close the trip?"
        body="Everyone sees these final numbers and who pays whom. The route and expenses become read-only. You can reopen it from trip settings."
        confirmLabel="Close and settle"
        onConfirm={close}
        onClose={() => setConfirm(false)}
      />
    </section>
  );
}

const tooltipStyle = {
  background: 'var(--surface)',
  border: '1px solid var(--line)',
  borderRadius: 12,
  color: 'var(--text)',
  fontSize: 13,
};

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="card p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 font-display text-2xl font-extrabold tabular">{value}</p>
    </div>
  );
}

function ChartCard({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <figure className="card p-5">
      <figcaption className="mb-3">
        <h3 className="text-lg font-bold">{title}</h3>
        <p className="text-sm text-muted">{description}</p>
      </figcaption>
      {children}
    </figure>
  );
}
