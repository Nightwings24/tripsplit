import type { Expense, Member, MemberId, Millis, Minor, Payment } from '../types';
import { computeShares } from './split';

export interface PersonLedger {
  id: MemberId;
  /** Total this person paid for group expenses. */
  paid: Minor;
  /** Total this person consumed (their share of expenses). */
  consumed: Minor;
  /** Settlement payments this person sent to others. */
  sent: Minor;
  /** Settlement payments this person received from others. */
  received: Minor;
  /** paid - consumed + sent - received. Positive = is owed money, negative = owes. */
  net: Minor;
}

export interface LedgerOptions {
  /** Only count expenses and payments dated at or before this time. */
  asOf?: Millis;
}

/**
 * Build each member's ledger from expenses and recorded payments.
 *
 * The payer's own share is subtracted from what they paid, so nobody ever
 * "owes themselves". The sum of all `net` values is always exactly zero.
 */
export function computeLedger(
  members: readonly Member[],
  expenses: readonly Expense[],
  payments: readonly Payment[] = [],
  options: LedgerOptions = {},
): Map<MemberId, PersonLedger> {
  const ledger = new Map<MemberId, PersonLedger>();
  const row = (id: MemberId): PersonLedger => {
    let r = ledger.get(id);
    if (!r) {
      r = { id, paid: 0, consumed: 0, sent: 0, received: 0, net: 0 };
      ledger.set(id, r);
    }
    return r;
  };
  for (const m of members) row(m.id);

  const inRange = (t: Millis) => options.asOf === undefined || t <= options.asOf;

  for (const expense of expenses) {
    if (!inRange(expense.date)) continue;
    row(expense.paidBy).paid += expense.amount;
    for (const [id, share] of computeShares(expense, members).shares) {
      row(id).consumed += share;
    }
  }

  for (const p of payments) {
    if (!inRange(p.date) || p.from === p.to) continue;
    row(p.from).sent += p.amount;
    row(p.to).received += p.amount;
  }

  for (const r of ledger.values()) {
    r.net = r.paid - r.consumed + r.sent - r.received;
  }
  return ledger;
}

/** Net balance per member: positive is owed money, negative owes money. */
export function netBalances(
  members: readonly Member[],
  expenses: readonly Expense[],
  payments: readonly Payment[] = [],
  options: LedgerOptions = {},
): Map<MemberId, Minor> {
  const out = new Map<MemberId, Minor>();
  for (const [id, r] of computeLedger(members, expenses, payments, options)) out.set(id, r.net);
  return out;
}

export interface BalancePoint {
  t: Millis;
  balances: Record<MemberId, Minor>;
}

/**
 * Running balance of every member after each expense / payment, in time
 * order. Powers the "balance over time" chart (requirement 4.4).
 */
export function balanceTimeline(
  members: readonly Member[],
  expenses: readonly Expense[],
  payments: readonly Payment[] = [],
): BalancePoint[] {
  type Event = { t: Millis; apply: (b: Record<MemberId, Minor>) => void };
  const events: Event[] = [];

  for (const e of expenses) {
    const { shares } = computeShares(e, members);
    events.push({
      t: e.date,
      apply: (b) => {
        b[e.paidBy] = (b[e.paidBy] ?? 0) + e.amount;
        for (const [id, s] of shares) b[id] = (b[id] ?? 0) - s;
      },
    });
  }
  for (const p of payments) {
    events.push({
      t: p.date,
      apply: (b) => {
        b[p.from] = (b[p.from] ?? 0) + p.amount;
        b[p.to] = (b[p.to] ?? 0) - p.amount;
      },
    });
  }
  events.sort((a, b) => a.t - b.t);

  const current: Record<MemberId, Minor> = Object.fromEntries(members.map((m) => [m.id, 0]));
  return events.map((ev) => {
    ev.apply(current);
    return { t: ev.t, balances: { ...current } };
  });
}
