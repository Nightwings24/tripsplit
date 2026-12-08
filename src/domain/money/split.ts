import type { Expense, Member, MemberId, Minor } from '../types';
import { allocate, rotateBySeed } from './allocate';
import { resolveParticipants, type ParticipantResolution } from './eligibility';

export const PERCENT_TOTAL = 10_000; // basis points: 100.00%

export interface ShareResult {
  /** Amount each participant consumed, minor units. Sums exactly to the expense amount. */
  shares: Map<MemberId, Minor>;
  resolution: ParticipantResolution;
  /** True when some requested weight was dropped and the rest were rescaled. */
  rescaled: boolean;
}

export class SplitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SplitError';
  }
}

/**
 * Compute how much each person consumed for one expense.
 *
 * Guarantees:
 * - Every share is a non-negative integer.
 * - Shares always add up to exactly `expense.amount` (largest-remainder rounding).
 * - The late-joiner / early-leaver rule is applied (see eligibility.ts).
 * - If nobody is eligible, the payer carries the full cost, so the expense
 *   still balances and nobody is charged unfairly.
 */
export function computeShares(expense: Expense, members: readonly Member[]): ShareResult {
  const resolution = resolveParticipants(expense, members);
  const people = resolution.effective;

  if (people.length === 0) {
    return {
      shares: new Map([[expense.paidBy, expense.amount]]),
      resolution,
      rescaled: false,
    };
  }

  if (expense.splitType === 'equal') {
    const order = rotateBySeed([...people].sort(), expense.id);
    return {
      shares: allocate(
        expense.amount,
        order.map((id) => [id, 1] as const),
      ),
      resolution,
      rescaled: false,
    };
  }

  const weights = expense.weights ?? {};
  const entries = [...people].sort().map((id) => [id, weights[id] ?? 0] as const);
  const requestedWeight = Object.entries(weights)
    .filter(([id]) => expense.participantMode === 'everyone' || expense.participants.includes(id))
    .reduce((sum, [, w]) => sum + w, 0);
  const keptWeight = entries.reduce((sum, [, w]) => sum + w, 0);

  if (keptWeight === 0) {
    // Everyone who had weight was excluded; fall back to equal among the rest.
    return {
      shares: allocate(
        expense.amount,
        entries.map(([id]) => [id, 1] as const),
      ),
      resolution,
      rescaled: true,
    };
  }

  return {
    shares: allocate(expense.amount, entries),
    resolution,
    rescaled: keptWeight !== requestedWeight,
  };
}

export interface SplitValidation {
  ok: boolean;
  /** Difference still to assign (target - entered). Positive = under-assigned. */
  remaining: number;
  message?: string;
}

/** Validate user-entered weights before saving an expense. */
export function validateWeights(
  splitType: Expense['splitType'],
  amount: Minor,
  participants: readonly MemberId[],
  weights: Record<MemberId, number>,
): SplitValidation {
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    return { ok: false, remaining: 0, message: 'Amount must be greater than zero.' };
  }
  if (participants.length === 0) {
    return { ok: false, remaining: 0, message: 'Pick at least one person to split with.' };
  }
  if (splitType === 'equal') return { ok: true, remaining: 0 };

  let sum = 0;
  for (const id of participants) {
    const w = weights[id] ?? 0;
    if (!Number.isSafeInteger(w) || w < 0) {
      return { ok: false, remaining: 0, message: 'Values must be whole, non-negative numbers.' };
    }
    sum += w;
  }

  if (splitType === 'exact') {
    const remaining = amount - sum;
    return remaining === 0
      ? { ok: true, remaining }
      : {
          ok: false,
          remaining,
          message: remaining > 0 ? 'Exact amounts are less than the total.' : 'Exact amounts exceed the total.',
        };
  }
  if (splitType === 'percent') {
    const remaining = PERCENT_TOTAL - sum;
    return remaining === 0
      ? { ok: true, remaining }
      : { ok: false, remaining, message: 'Percentages must add up to 100%.' };
  }
  // shares
  return sum > 0
    ? { ok: true, remaining: 0 }
    : { ok: false, remaining: 0, message: 'Give at least one person a share.' };
}
