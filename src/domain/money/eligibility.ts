import type { Expense, Member, MemberId, Millis } from '../types';

/**
 * A member is "on the trip" at time `t` when they had joined by then and had
 * not yet left. `leftAt` is exclusive: an expense dated exactly at the leave
 * time is not charged to the person who left.
 */
export function isOnTripAt(member: Member, t: Millis): boolean {
  return member.joinedAt <= t && (member.leftAt === null || t < member.leftAt);
}

export type ExclusionReason = 'not-joined-yet' | 'already-left' | 'unknown-member';

export interface ParticipantResolution {
  /** Members who actually share this expense. */
  effective: MemberId[];
  /**
   * Requested participants who were dropped by the late-joiner / early-leaver
   * rule (for `everyone`, the members who were not on the trip at that date).
   */
  excluded: Array<{ id: MemberId; reason: ExclusionReason }>;
}

export function exclusionReason(member: Member | undefined, t: Millis): ExclusionReason | null {
  if (!member) return 'unknown-member';
  if (t < member.joinedAt) return 'not-joined-yet';
  if (member.leftAt !== null && t >= member.leftAt) return 'already-left';
  return null;
}

/**
 * Work out who is charged for an expense.
 *
 * Late-joiner / early-leaver rule (problem statement 4.3.3):
 * - By default a member is charged only for expenses dated while they were on the trip.
 * - The admin can override this per expense with `explicitIncludes`.
 *
 * The rule is enforced here, at calculation time, so it also holds when a
 * member is marked as left after an expense was already entered.
 */
export function resolveParticipants(
  expense: Pick<Expense, 'date' | 'participantMode' | 'participants' | 'explicitIncludes'>,
  members: readonly Member[],
): ParticipantResolution {
  const byId = new Map(members.map((m) => [m.id, m]));
  const overrides = new Set(expense.explicitIncludes ?? []);
  const requested =
    expense.participantMode === 'everyone'
      ? members.map((m) => m.id)
      : dedupe(expense.participants);

  const effective: MemberId[] = [];
  const excluded: ParticipantResolution['excluded'] = [];

  for (const id of requested) {
    const member = byId.get(id);
    const reason = exclusionReason(member, expense.date);
    if (reason === 'unknown-member') {
      excluded.push({ id, reason });
    } else if (reason === null || overrides.has(id)) {
      effective.push(id);
    } else {
      excluded.push({ id, reason });
    }
  }

  // Explicit includes always count, even when not in the selected list.
  for (const id of overrides) {
    if (byId.has(id) && !effective.includes(id)) effective.push(id);
  }

  return { effective, excluded };
}

/** Members a new expense at time `t` should include by default. */
export function defaultParticipants(members: readonly Member[], t: Millis): MemberId[] {
  return members.filter((m) => isOnTripAt(m, t)).map((m) => m.id);
}

function dedupe<T>(items: readonly T[]): T[] {
  return [...new Set(items)];
}
