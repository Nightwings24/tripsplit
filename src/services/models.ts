import { Timestamp, type DocumentData, type QueryDocumentSnapshot } from 'firebase/firestore';
import type { Expense, Member, Payment, Stop } from '@/domain';

/** Trip as stored in Firestore, with timestamps converted to epoch millis. */
export interface Trip {
  id: string;
  name: string;
  origin: string;
  destination: string;
  startDate: number;
  endDate: number;
  baseCurrency: string;
  joinCode: string;
  status: 'active' | 'closed';
  closedAt: number | null;
  createdBy: string;
  memberIds: string[];
  adminIds: string[];
  budget: number | null;
  categoryBudgets: Partial<Record<string, number>>;
  coverHue: number;
  isDemo: boolean;
  createdAt: number;
}

export interface TripMember extends Member {
  photoURL?: string | null;
  /** Guest members are added by an admin and have no account. */
  isGuest: boolean;
}

export interface TripStop extends Stop {
  version: number;
  updatedBy: string | null;
  updatedAt: number | null;
  ai?: StopGuide | null;
}

export interface StopGuide {
  summary: string;
  places: Array<{ name: string; why: string }>;
  food: Array<{ name: string; why: string }>;
  tips: string[];
  bestFor?: string;
  generatedAt: number;
}

export interface TripExpense extends Expense {
  version: number;
  createdBy: string;
  createdAt: number | null;
  updatedBy: string | null;
  notes?: string;
}

export interface TripPayment extends Payment {
  method: 'upi' | 'cash' | 'bank' | 'other';
  note?: string;
  createdBy: string;
}

export interface Activity {
  id: string;
  actorId: string;
  actorName: string;
  kind: 'trip' | 'member' | 'stop' | 'expense' | 'payment';
  text: string;
  ts: number;
}

export interface Comment {
  id: string;
  targetId: string;
  authorId: string;
  authorName: string;
  text: string;
  ts: number;
}

export interface Presence {
  id: string;
  name: string;
  lastSeen: number;
  view: string;
}

export const millis = (v: unknown): number | null => {
  if (v == null) return null;
  if (v instanceof Timestamp) return v.toMillis();
  if (typeof v === 'number') return v;
  if (typeof v === 'object' && 'toMillis' in (v as object)) return (v as Timestamp).toMillis();
  return null;
};

export const ts = (ms: number | null | undefined): Timestamp | null =>
  ms == null ? null : Timestamp.fromMillis(ms);

type Snap = QueryDocumentSnapshot<DocumentData>;

export function toTrip(s: Snap | { id: string; data: () => DocumentData | undefined }): Trip {
  const d = s.data() ?? {};
  return {
    id: s.id,
    name: d.name ?? 'Untitled trip',
    origin: d.origin ?? '',
    destination: d.destination ?? '',
    startDate: millis(d.startDate) ?? Date.now(),
    endDate: millis(d.endDate) ?? Date.now(),
    baseCurrency: d.baseCurrency ?? 'INR',
    joinCode: d.joinCode ?? '',
    status: d.status === 'closed' ? 'closed' : 'active',
    closedAt: millis(d.closedAt),
    createdBy: d.createdBy ?? '',
    memberIds: d.memberIds ?? [],
    adminIds: d.adminIds ?? [],
    budget: d.budget ?? null,
    categoryBudgets: d.categoryBudgets ?? {},
    coverHue: d.coverHue ?? 230,
    isDemo: Boolean(d.isDemo),
    createdAt: millis(d.createdAt) ?? 0,
  };
}

export function toMember(s: Snap): TripMember {
  const d = s.data();
  return {
    id: s.id,
    name: d.name ?? 'Someone',
    role: d.role === 'admin' ? 'admin' : 'member',
    // Pending server timestamps read as null locally: treat as "now" until confirmed.
    joinedAt: millis(d.joinedAt) ?? Date.now(),
    leftAt: millis(d.leftAt),
    upiId: d.upiId ?? null,
    photoURL: d.photoURL ?? null,
    isGuest: Boolean(d.isGuest),
  };
}

export function toStop(s: Snap): TripStop {
  const d = s.data();
  return {
    id: s.id,
    name: d.name ?? '',
    order: d.order ?? 'a0',
    arriveAt: millis(d.arriveAt),
    departAt: millis(d.departAt),
    notes: d.notes ?? '',
    lat: d.lat ?? null,
    lng: d.lng ?? null,
    modeToNext: d.modeToNext ?? 'car',
    version: d.version ?? 1,
    updatedBy: d.updatedBy ?? null,
    updatedAt: millis(d.updatedAt),
    ai: d.ai ? { ...d.ai, generatedAt: millis(d.ai.generatedAt) ?? 0 } : null,
  };
}

export function toExpense(s: Snap): TripExpense {
  const d = s.data();
  return {
    id: s.id,
    title: d.title ?? '',
    amount: d.amount ?? 0,
    category: d.category ?? 'other',
    date: millis(d.date) ?? Date.now(),
    paidBy: d.paidBy ?? '',
    splitType: d.splitType ?? 'equal',
    participantMode: d.participantMode ?? 'selected',
    participants: d.participants ?? [],
    weights: d.weights ?? {},
    explicitIncludes: d.explicitIncludes ?? [],
    isFixed: Boolean(d.isFixed),
    stopId: d.stopId ?? null,
    original: d.original ?? null,
    notes: d.notes ?? '',
    version: d.version ?? 1,
    createdBy: d.createdBy ?? '',
    createdAt: millis(d.createdAt),
    updatedBy: d.updatedBy ?? null,
  };
}

export function toPayment(s: Snap): TripPayment {
  const d = s.data();
  return {
    id: s.id,
    from: d.from,
    to: d.to,
    amount: d.amount ?? 0,
    date: millis(d.date) ?? Date.now(),
    method: d.method ?? 'other',
    note: d.note ?? '',
    createdBy: d.createdBy ?? '',
  };
}

export function toActivity(s: Snap): Activity {
  const d = s.data();
  return {
    id: s.id,
    actorId: d.actorId,
    actorName: d.actorName ?? 'Someone',
    kind: d.kind ?? 'trip',
    text: d.text ?? '',
    ts: millis(d.ts) ?? Date.now(),
  };
}

export function toComment(s: Snap): Comment {
  const d = s.data();
  return {
    id: s.id,
    targetId: d.targetId,
    authorId: d.authorId,
    authorName: d.authorName ?? 'Someone',
    text: d.text ?? '',
    ts: millis(d.ts) ?? Date.now(),
  };
}

export function toPresence(s: Snap): Presence {
  const d = s.data();
  return { id: s.id, name: d.name ?? '', lastSeen: millis(d.lastSeen) ?? 0, view: d.view ?? '' };
}
