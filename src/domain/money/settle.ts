import type { MemberId, Minor, Transfer } from '../types';

/**
 * Largest number of people for which the exact (provably minimal) algorithm
 * runs. 2^16 subsets x 16 is about one million steps: instant in a browser.
 */
export const OPTIMAL_LIMIT = 16;

export interface SettlementPlan {
  transfers: Transfer[];
  /** `optimal` when the transfer count is proven minimal, `greedy` otherwise. */
  method: 'optimal' | 'greedy';
}

/**
 * Turn net balances into the fewest possible payments.
 *
 * Why this works: only each person's *net* balance matters, so circular debts
 * (A owes B, B owes C, C owes A) cancel out before any payment is planned.
 *
 * Minimum transfers: if the people with a non-zero balance can be split into
 * k groups that each sum to zero, each group can be settled with (size - 1)
 * payments, so the total is n - k. Maximising k gives the true minimum. We
 * find the best k with a dynamic programme over subsets (exact for up to
 * OPTIMAL_LIMIT people), then settle each group greedily. For larger groups
 * we fall back to the classic greedy "largest debtor pays largest creditor",
 * which needs at most n - 1 payments.
 *
 * Output is deterministic for the same input.
 */
export function settle(balances: ReadonlyMap<MemberId, Minor>): SettlementPlan {
  let total = 0;
  const people: Array<{ id: MemberId; amount: Minor }> = [];
  for (const [id, amount] of [...balances].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (!Number.isSafeInteger(amount)) throw new TypeError(`balance for ${id} is not an integer`);
    total += amount;
    if (amount !== 0) people.push({ id, amount });
  }
  if (total !== 0) throw new RangeError(`balances must sum to zero, got ${total}`);

  if (people.length <= OPTIMAL_LIMIT) {
    const groups = zeroSumGroups(people.map((p) => p.amount));
    const transfers = groups.flatMap((g) => greedy(g.map((i) => people[i])));
    return { transfers: sortTransfers(transfers), method: 'optimal' };
  }
  return { transfers: sortTransfers(greedy(people)), method: 'greedy' };
}

/**
 * Partition indices of `amounts` (which sum to zero) into the maximum number
 * of disjoint zero-sum groups.
 */
export function zeroSumGroups(amounts: readonly Minor[]): number[][] {
  const n = amounts.length;
  if (n === 0) return [];
  const size = 1 << n;
  const sum = new Float64Array(size);
  const dp = new Int16Array(size);

  for (let mask = 1; mask < size; mask++) {
    const low = mask & -mask;
    const bit = 31 - Math.clz32(low);
    sum[mask] = sum[mask ^ low] + amounts[bit];
  }
  for (let mask = 1; mask < size; mask++) {
    let best = 0;
    for (let i = 0; i < n; i++) {
      if (mask & (1 << i)) {
        const v = dp[mask ^ (1 << i)];
        if (v > best) best = v;
      }
    }
    dp[mask] = best + (sum[mask] === 0 ? 1 : 0);
  }

  // Walk back from the full set, removing one element at a time while
  // keeping on an optimal path. Every zero-sum mask on the path closes a group.
  const groups: number[][] = [];
  let current: number[] = [];
  let mask = size - 1;
  while (mask) {
    const target = dp[mask] - (sum[mask] === 0 ? 1 : 0);
    if (sum[mask] === 0 && current.length > 0) {
      groups.push(current);
      current = [];
    }
    for (let i = 0; i < n; i++) {
      if (mask & (1 << i) && dp[mask ^ (1 << i)] === target) {
        current.push(i);
        mask ^= 1 << i;
        break;
      }
    }
  }
  if (current.length) groups.push(current);
  return groups.map((g) => g.sort((a, b) => a - b));
}

/** Largest debtor pays largest creditor until everyone is square. */
function greedy(people: ReadonlyArray<{ id: MemberId; amount: Minor }>): Transfer[] {
  const creditors = people.filter((p) => p.amount > 0).map((p) => ({ ...p }));
  const debtors = people.filter((p) => p.amount < 0).map((p) => ({ id: p.id, amount: -p.amount }));
  const byAmount = (a: { id: string; amount: number }, b: { id: string; amount: number }) =>
    b.amount - a.amount || (a.id < b.id ? -1 : 1);

  const transfers: Transfer[] = [];
  while (creditors.length && debtors.length) {
    creditors.sort(byAmount);
    debtors.sort(byAmount);
    const c = creditors[0];
    const d = debtors[0];
    const amount = Math.min(c.amount, d.amount);
    transfers.push({ from: d.id, to: c.id, amount });
    c.amount -= amount;
    d.amount -= amount;
    if (c.amount === 0) creditors.shift();
    if (d.amount === 0) debtors.shift();
  }
  return transfers;
}

function sortTransfers(transfers: Transfer[]): Transfer[] {
  return transfers.sort((a, b) => b.amount - a.amount || a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
}
