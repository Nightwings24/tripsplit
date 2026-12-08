import type { Category, Expense, Member, MemberId, Millis, Minor, Payment } from '../types';
import { CATEGORIES } from '../types';
import { computeLedger, type PersonLedger } from './balances';
import { computeShares } from './split';

export interface TripAnalytics {
  total: Minor;
  expenseCount: number;
  perPerson: PersonLedger[];
  byCategory: Array<{ category: Category; amount: Minor }>;
  /** One entry per calendar day that has spending, sorted by day. */
  byDay: Array<{ day: string; amount: Minor; byCategory: Partial<Record<Category, Minor>> }>;
  byStop: Array<{ stopId: string | null; amount: Minor }>;
  /** Members' consumption per category, for "who spent on what". */
  consumptionByCategory: Record<MemberId, Partial<Record<Category, Minor>>>;
  largestExpense: Expense | null;
  /** Average spend per person per day on the trip (consumption / days present). */
  dailyAveragePerPerson: Record<MemberId, Minor>;
}

/** Calendar day key in the user's local time zone, e.g. 2025-03-14. */
export const localDayKey = (t: Millis): string => {
  const d = new Date(t);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
};

const DAY = 86_400_000;

export function analyzeTrip(
  members: readonly Member[],
  expenses: readonly Expense[],
  payments: readonly Payment[] = [],
  opts: { dayKey?: (t: Millis) => string; tripEnd?: Millis } = {},
): TripAnalytics {
  const dayKey = opts.dayKey ?? localDayKey;
  const ledger = computeLedger(members, expenses, payments);

  const categoryTotals = new Map<Category, Minor>(CATEGORIES.map((c) => [c, 0]));
  const dayTotals = new Map<string, { amount: Minor; byCategory: Partial<Record<Category, Minor>> }>();
  const stopTotals = new Map<string | null, Minor>();
  const consumptionByCategory: TripAnalytics['consumptionByCategory'] = {};
  let total = 0;
  let largest: Expense | null = null;

  for (const e of expenses) {
    total += e.amount;
    if (!largest || e.amount > largest.amount) largest = e;
    categoryTotals.set(e.category, (categoryTotals.get(e.category) ?? 0) + e.amount);

    const key = dayKey(e.date);
    const day = dayTotals.get(key) ?? { amount: 0, byCategory: {} };
    day.amount += e.amount;
    day.byCategory[e.category] = (day.byCategory[e.category] ?? 0) + e.amount;
    dayTotals.set(key, day);

    const stop = e.stopId ?? null;
    stopTotals.set(stop, (stopTotals.get(stop) ?? 0) + e.amount);

    for (const [id, share] of computeShares(e, members).shares) {
      const row = (consumptionByCategory[id] ??= {});
      row[e.category] = (row[e.category] ?? 0) + share;
    }
  }

  const end = opts.tripEnd ?? Math.max(0, ...expenses.map((e) => e.date));
  const dailyAveragePerPerson: Record<MemberId, Minor> = {};
  for (const m of members) {
    const until = Math.min(m.leftAt ?? end, end);
    const days = Math.max(1, Math.ceil((until - m.joinedAt) / DAY));
    dailyAveragePerPerson[m.id] = Math.round((ledger.get(m.id)?.consumed ?? 0) / days);
  }

  return {
    total,
    expenseCount: expenses.length,
    perPerson: members.map((m) => ledger.get(m.id)!),
    byCategory: CATEGORIES.map((category) => ({ category, amount: categoryTotals.get(category) ?? 0 })).filter(
      (c) => c.amount > 0,
    ),
    byDay: [...dayTotals.entries()]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([day, v]) => ({ day, ...v })),
    byStop: [...stopTotals.entries()].map(([stopId, amount]) => ({ stopId, amount })),
    consumptionByCategory,
    largestExpense: largest,
    dailyAveragePerPerson,
  };
}

/**
 * Line-by-line explanation of a person's balance: for every expense they
 * paid for or shared, how it moved their balance. Powers "Why do I owe this?".
 */
export function explainBalance(
  memberId: MemberId,
  members: readonly Member[],
  expenses: readonly Expense[],
  payments: readonly Payment[] = [],
): Array<{ kind: 'expense' | 'payment'; id: string; label: string; date: Millis; delta: Minor; note?: string }> {
  const lines: ReturnType<typeof explainBalance> = [];
  for (const e of expenses) {
    const { shares, resolution } = computeShares(e, members);
    const share = shares.get(memberId) ?? 0;
    const paid = e.paidBy === memberId ? e.amount : 0;
    const excluded = resolution.excluded.find((x) => x.id === memberId);
    if (paid === 0 && share === 0 && !excluded) continue;
    let note: string | undefined;
    if (excluded?.reason === 'not-joined-yet') note = 'Not charged: joined after this expense';
    else if (excluded?.reason === 'already-left') note = 'Not charged: had left before this expense';
    else if (paid && share) note = `Paid ${paid}, own share ${share}`;
    lines.push({ kind: 'expense', id: e.id, label: e.title, date: e.date, delta: paid - share, note });
  }
  for (const p of payments) {
    if (p.from === p.to) continue;
    if (p.from === memberId) lines.push({ kind: 'payment', id: p.id, label: 'Settlement sent', date: p.date, delta: p.amount });
    if (p.to === memberId)
      lines.push({ kind: 'payment', id: p.id, label: 'Settlement received', date: p.date, delta: -p.amount });
  }
  return lines.sort((a, b) => a.date - b.date);
}
