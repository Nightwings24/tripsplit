/**
 * Core domain types for TripSplit.
 *
 * All money values are integers in the currency's minor unit (paise for INR,
 * cents for USD). Timestamps are epoch milliseconds. The domain layer has no
 * dependency on Firebase or React so it can be unit-tested in isolation.
 */

export type MemberId = string;

/** Integer amount in minor units (e.g. paise). Never a float. */
export type Minor = number;

/** Epoch milliseconds. */
export type Millis = number;

export const CATEGORIES = [
  'stay',
  'food',
  'transport',
  'activities',
  'shopping',
  'other',
] as const;
export type Category = (typeof CATEGORIES)[number];

export const TRAVEL_MODES = ['car', 'bus', 'train', 'flight', 'bike', 'walk'] as const;
export type TravelMode = (typeof TRAVEL_MODES)[number];

export const SPLIT_TYPES = ['equal', 'exact', 'percent', 'shares'] as const;
export type SplitType = (typeof SPLIT_TYPES)[number];

export type Role = 'admin' | 'member';

export interface Member {
  id: MemberId;
  name: string;
  role: Role;
  /** When the member joined the trip. Expenses dated before this are not charged by default. */
  joinedAt: Millis;
  /** When the member left the trip, or null. Expenses dated at or after this are not charged by default. */
  leftAt: Millis | null;
  upiId?: string | null;
}

/**
 * - `everyone`: split among every member who is on the trip at the expense date
 *   (resolved at calculation time, so it adapts when someone joins or leaves).
 * - `selected`: split among the listed participants only.
 */
export type ParticipantMode = 'everyone' | 'selected';

export interface Expense {
  id: string;
  title: string;
  /** Amount in the trip's base currency, minor units. Always > 0. */
  amount: Minor;
  category: Category;
  /** When the expense happened. Drives the late-joiner / early-leaver rule. */
  date: Millis;
  paidBy: MemberId;
  splitType: SplitType;
  participantMode: ParticipantMode;
  /** Used when participantMode is `selected`. */
  participants: MemberId[];
  /**
   * Split weights per participant, meaning depends on splitType:
   * - exact: amount in minor units (must sum to `amount`)
   * - percent: basis points (must sum to 10000)
   * - shares: positive integer shares
   * - equal: ignored
   */
  weights?: Record<MemberId, number>;
  /**
   * Members the admin explicitly included even though they were not on the
   * trip at the expense date (late joiner / early leaver override).
   */
  explicitIncludes?: MemberId[];
  /** Pre-booked / fixed cost entered up front (hotel, tickets, rental). */
  isFixed?: boolean;
  /** Optional link to a stop on the route. */
  stopId?: string | null;
  /** Original currency info when the expense was entered in a foreign currency. */
  original?: { currency: string; amount: Minor; rate: number } | null;
}

/** A recorded settlement payment between two members. */
export interface Payment {
  id: string;
  from: MemberId;
  to: MemberId;
  amount: Minor;
  date: Millis;
}

/** A suggested transfer in a settlement plan. */
export interface Transfer {
  from: MemberId;
  to: MemberId;
  amount: Minor;
}

export interface Stop {
  id: string;
  name: string;
  /** Fractional-index sort key; lexical order defines the route order. */
  order: string;
  arriveAt: Millis | null;
  departAt: Millis | null;
  notes?: string;
  lat?: number | null;
  lng?: number | null;
  /** Mode of travel from this stop to the next stop. Ignored on the last stop. */
  modeToNext: TravelMode;
}
