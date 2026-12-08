import {
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  increment,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type DocumentReference,
} from 'firebase/firestore';
import { initialOrderKeys, type Category, type ParticipantMode, type SplitType, type TravelMode } from '@/domain';
import { db } from './firebase';
import { ts, type Activity, type StopGuide, type TripExpense, type TripPayment } from './models';

/** Thrown when someone else saved the same item after you opened it. */
export class ConflictError extends Error {
  readonly latestVersion: number;
  constructor(latestVersion: number) {
    super('Someone else changed this while you were editing.');
    this.name = 'ConflictError';
    this.latestVersion = latestVersion;
  }
}

export interface Actor {
  uid: string;
  name: string;
}

const tripRef = (tripId: string) => doc(db, 'trips', tripId);
const sub = (tripId: string, name: string) => collection(db, 'trips', tripId, name);
const subDoc = (tripId: string, name: string, id: string) => doc(db, 'trips', tripId, name, id);

// Unambiguous characters: no 0/O, 1/I/L.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function generateJoinCode(length = 6): string {
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

/** Append an entry to the trip's activity feed. Never blocks the main action. */
export function logActivity(tripId: string, actor: Actor, kind: Activity['kind'], text: string): void {
  addDoc(sub(tripId, 'activity'), {
    actorId: actor.uid,
    actorName: actor.name,
    kind,
    text: text.slice(0, 300),
    ts: serverTimestamp(),
  }).catch(() => undefined);
}

// ---------------------------------------------------------------- trips

export interface NewTrip {
  name: string;
  origin: string;
  destination: string;
  startDate: number;
  endDate: number;
  baseCurrency: string;
  budget?: number | null;
}

export async function createTrip(actor: Actor, input: NewTrip): Promise<string> {
  const ref = doc(collection(db, 'trips'));
  for (let attempt = 0; attempt < 5; attempt++) {
    const joinCode = generateJoinCode();
    const batch = writeBatch(db);
    batch.set(ref, {
      name: input.name.trim(),
      origin: input.origin.trim(),
      destination: input.destination.trim(),
      startDate: Timestamp.fromMillis(input.startDate),
      endDate: Timestamp.fromMillis(input.endDate),
      baseCurrency: input.baseCurrency,
      joinCode,
      status: 'active',
      closedAt: null,
      createdBy: actor.uid,
      memberIds: [actor.uid],
      adminIds: [actor.uid],
      budget: input.budget ?? null,
      categoryBudgets: {},
      coverHue: Math.floor(Math.random() * 360),
      isDemo: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(subDoc(ref.id, 'members', actor.uid), {
      name: actor.name,
      role: 'admin',
      joinedAt: Timestamp.fromMillis(Math.min(input.startDate, Date.now())),
      leftAt: null,
      upiId: null,
      isGuest: false,
    });
    batch.set(doc(db, 'joinCodes', joinCode), { tripId: ref.id, tripName: input.name.trim(), createdBy: actor.uid });
    try {
      await batch.commit();
      break;
    } catch (err) {
      // A join code collision is rejected by the rules; retry with a new code.
      if (attempt === 4) throw err;
    }
  }

  // Origin and destination become the first and last stops of the route.
  const [k1, k2] = initialOrderKeys(2);
  const stops = writeBatch(db);
  const base = { notes: '', lat: null, lng: null, version: 1, updatedBy: actor.uid, updatedAt: serverTimestamp() };
  if (input.origin.trim()) {
    stops.set(doc(sub(ref.id, 'stops')), {
      ...base,
      name: input.origin.trim(),
      order: k1,
      arriveAt: null,
      departAt: Timestamp.fromMillis(input.startDate),
      modeToNext: 'train',
    });
  }
  if (input.destination.trim()) {
    stops.set(doc(sub(ref.id, 'stops')), {
      ...base,
      name: input.destination.trim(),
      order: k2,
      arriveAt: Timestamp.fromMillis(input.endDate),
      departAt: null,
      modeToNext: 'car',
    });
  }
  await stops.commit();
  logActivity(ref.id, actor, 'trip', `created the trip “${input.name.trim()}”`);
  return ref.id;
}

export async function updateTrip(
  tripId: string,
  patch: Partial<Pick<NewTrip, 'name' | 'origin' | 'destination' | 'startDate' | 'endDate' | 'baseCurrency' | 'budget'>> & {
    categoryBudgets?: Partial<Record<Category, number>>;
  },
): Promise<void> {
  const data: Record<string, unknown> = { ...patch, updatedAt: serverTimestamp() };
  if (patch.startDate !== undefined) data.startDate = Timestamp.fromMillis(patch.startDate);
  if (patch.endDate !== undefined) data.endDate = Timestamp.fromMillis(patch.endDate);
  await updateDoc(tripRef(tripId), data);
}

export async function setTripStatus(tripId: string, actor: Actor, status: 'active' | 'closed'): Promise<void> {
  await updateDoc(tripRef(tripId), {
    status,
    closedAt: status === 'closed' ? serverTimestamp() : null,
    updatedAt: serverTimestamp(),
  });
  logActivity(tripId, actor, 'trip', status === 'closed' ? 'closed the trip and settled up' : 'reopened the trip');
}

export async function regenerateJoinCode(tripId: string, tripName: string, actor: Actor, oldCode: string): Promise<string> {
  const code = generateJoinCode();
  const batch = writeBatch(db);
  batch.update(tripRef(tripId), { joinCode: code, updatedAt: serverTimestamp() });
  batch.set(doc(db, 'joinCodes', code), { tripId, tripName, createdBy: actor.uid });
  if (oldCode) batch.delete(doc(db, 'joinCodes', oldCode));
  await batch.commit();
  return code;
}

export async function deleteTrip(tripId: string, joinCode: string): Promise<void> {
  const batch = writeBatch(db);
  if (joinCode) batch.delete(doc(db, 'joinCodes', joinCode));
  batch.delete(tripRef(tripId));
  await batch.commit();
}

// ---------------------------------------------------------------- joining

export interface JoinPreview {
  tripId: string;
  tripName: string;
}

export async function lookupJoinCode(code: string): Promise<JoinPreview | null> {
  const clean = code.trim().toUpperCase();
  if (!/^[A-Z0-9]{4,10}$/.test(clean)) return null;
  const snap = await getDoc(doc(db, 'joinCodes', clean));
  if (!snap.exists()) return null;
  const d = snap.data();
  return { tripId: d.tripId, tripName: d.tripName ?? 'Trip' };
}

/**
 * Join a trip. The member record stores the join time (server clock), which
 * drives the late-joiner rule: expenses dated before it are not charged.
 */
export async function joinTrip(code: string, actor: Actor): Promise<string> {
  const preview = await lookupJoinCode(code);
  if (!preview) throw new Error('That join code does not match any trip. Check the code and try again.');
  const memberRef = subDoc(preview.tripId, 'members', actor.uid);

  const batch = writeBatch(db);
  batch.set(memberRef, {
    name: actor.name,
    role: 'member',
    joinedAt: serverTimestamp(),
    leftAt: null,
    upiId: null,
    isGuest: false,
    joinCode: code.trim().toUpperCase(),
  });
  batch.update(tripRef(preview.tripId), { memberIds: arrayUnion(actor.uid), updatedAt: serverTimestamp() });
  try {
    await batch.commit();
  } catch (err) {
    // Already a member: the trip is readable, so just open it.
    const existing = await getDoc(tripRef(preview.tripId)).catch(() => null);
    if (existing?.exists()) return preview.tripId;
    throw err;
  }
  logActivity(preview.tripId, actor, 'member', 'joined the trip');
  return preview.tripId;
}

// ---------------------------------------------------------------- members

export async function addGuestMember(tripId: string, actor: Actor, name: string, joinedAt: number): Promise<void> {
  const ref = doc(sub(tripId, 'members'));
  await setDoc(ref, {
    name: name.trim(),
    role: 'member',
    joinedAt: Timestamp.fromMillis(joinedAt),
    leftAt: null,
    upiId: null,
    isGuest: true,
  });
  logActivity(tripId, actor, 'member', `added ${name.trim()} to the trip`);
}

export async function updateMember(
  tripId: string,
  memberId: string,
  patch: { name?: string; upiId?: string | null; joinedAt?: number; leftAt?: number | null },
): Promise<void> {
  const data: Record<string, unknown> = { ...patch };
  if (patch.joinedAt !== undefined) data.joinedAt = Timestamp.fromMillis(patch.joinedAt);
  if (patch.leftAt !== undefined) data.leftAt = ts(patch.leftAt);
  await updateDoc(subDoc(tripId, 'members', memberId), data);
}

export async function setMemberRole(tripId: string, memberId: string, role: 'admin' | 'member'): Promise<void> {
  const batch = writeBatch(db);
  batch.update(subDoc(tripId, 'members', memberId), { role });
  batch.update(tripRef(tripId), {
    adminIds: role === 'admin' ? arrayUnion(memberId) : arrayRemove(memberId),
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

export async function removeMember(tripId: string, memberId: string): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(subDoc(tripId, 'members', memberId));
  batch.update(tripRef(tripId), {
    memberIds: arrayRemove(memberId),
    adminIds: arrayRemove(memberId),
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

// ---------------------------------------------------------------- stops

export interface StopInput {
  name: string;
  arriveAt: number | null;
  departAt: number | null;
  notes: string;
  modeToNext: TravelMode;
  lat?: number | null;
  lng?: number | null;
}

export async function addStop(tripId: string, actor: Actor, input: StopInput & { order: string }): Promise<string> {
  const ref = await addDoc(sub(tripId, 'stops'), {
    name: input.name.trim(),
    order: input.order,
    arriveAt: ts(input.arriveAt),
    departAt: ts(input.departAt),
    notes: input.notes.trim(),
    modeToNext: input.modeToNext,
    lat: input.lat ?? null,
    lng: input.lng ?? null,
    version: 1,
    updatedBy: actor.uid,
    updatedAt: serverTimestamp(),
  });
  logActivity(tripId, actor, 'stop', `added the stop ${input.name.trim()}`);
  return ref.id;
}

/**
 * Save a full edit of a stop. Fails with ConflictError if someone else saved
 * it since `expectedVersion`, so no one's change is silently lost.
 */
export async function saveStop(
  tripId: string,
  stopId: string,
  actor: Actor,
  expectedVersion: number,
  input: StopInput,
): Promise<void> {
  const ref = subDoc(tripId, 'stops', stopId);
  await versionedUpdate(ref, expectedVersion, {
    name: input.name.trim(),
    arriveAt: ts(input.arriveAt),
    departAt: ts(input.departAt),
    notes: input.notes.trim(),
    modeToNext: input.modeToNext,
    lat: input.lat ?? null,
    lng: input.lng ?? null,
    updatedBy: actor.uid,
    updatedAt: serverTimestamp(),
  });
  logActivity(tripId, actor, 'stop', `updated ${input.name.trim()}`);
}

/** Single-field changes (travel mode, order) merge safely with concurrent edits. */
export async function patchStop(
  tripId: string,
  stopId: string,
  actor: Actor,
  patch: { modeToNext?: TravelMode; order?: string; lat?: number | null; lng?: number | null },
): Promise<void> {
  await updateDoc(subDoc(tripId, 'stops', stopId), {
    ...patch,
    version: increment(1),
    updatedBy: actor.uid,
    updatedAt: serverTimestamp(),
  });
}

/** Cache geocoded coordinates or an AI guide without bumping the edit version. */
export async function setStopExtras(
  tripId: string,
  stopId: string,
  patch: { lat?: number | null; lng?: number | null; ai?: StopGuide | null },
): Promise<void> {
  await updateDoc(subDoc(tripId, 'stops', stopId), patch);
}

export async function deleteStop(tripId: string, stopId: string, actor: Actor, name: string): Promise<void> {
  await deleteDoc(subDoc(tripId, 'stops', stopId));
  logActivity(tripId, actor, 'stop', `removed the stop ${name}`);
}

// ---------------------------------------------------------------- expenses

export interface ExpenseInput {
  title: string;
  amount: number;
  category: Category;
  date: number;
  paidBy: string;
  splitType: SplitType;
  participantMode: ParticipantMode;
  participants: string[];
  weights: Record<string, number>;
  explicitIncludes: string[];
  isFixed: boolean;
  stopId: string | null;
  original: TripExpense['original'];
  notes: string;
}

const expenseData = (input: ExpenseInput) => ({
  title: input.title.trim(),
  amount: input.amount,
  category: input.category,
  date: Timestamp.fromMillis(input.date),
  paidBy: input.paidBy,
  splitType: input.splitType,
  participantMode: input.participantMode,
  participants: input.participants,
  weights: input.splitType === 'equal' ? {} : input.weights,
  explicitIncludes: input.explicitIncludes,
  isFixed: input.isFixed,
  stopId: input.stopId,
  original: input.original ?? null,
  notes: input.notes.trim(),
});

export async function addExpense(tripId: string, actor: Actor, input: ExpenseInput): Promise<string> {
  const ref = await addDoc(sub(tripId, 'expenses'), {
    ...expenseData(input),
    version: 1,
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedBy: actor.uid,
    updatedAt: serverTimestamp(),
  });
  logActivity(tripId, actor, 'expense', `added “${input.title.trim()}”`);
  return ref.id;
}

export async function saveExpense(
  tripId: string,
  expenseId: string,
  actor: Actor,
  expectedVersion: number,
  input: ExpenseInput,
): Promise<void> {
  await versionedUpdate(subDoc(tripId, 'expenses', expenseId), expectedVersion, {
    ...expenseData(input),
    updatedBy: actor.uid,
    updatedAt: serverTimestamp(),
  });
  logActivity(tripId, actor, 'expense', `edited “${input.title.trim()}”`);
}

export async function deleteExpense(tripId: string, actor: Actor, expense: TripExpense): Promise<void> {
  await deleteDoc(subDoc(tripId, 'expenses', expense.id));
  logActivity(tripId, actor, 'expense', `deleted “${expense.title}”`);
}

/** Put a deleted expense back exactly as it was (undo). */
export async function restoreExpense(tripId: string, actor: Actor, expense: TripExpense): Promise<void> {
  const { id, version: _v, createdAt: _c, ...rest } = expense;
  await setDoc(subDoc(tripId, 'expenses', id), {
    ...expenseData({ ...rest, weights: rest.weights ?? {}, explicitIncludes: rest.explicitIncludes ?? [], isFixed: !!rest.isFixed, stopId: rest.stopId ?? null, original: rest.original ?? null, notes: rest.notes ?? '' }),
    version: 1,
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedBy: actor.uid,
    updatedAt: serverTimestamp(),
  });
  logActivity(tripId, actor, 'expense', `restored “${expense.title}”`);
}

// ---------------------------------------------------------------- payments

export async function recordPayment(
  tripId: string,
  actor: Actor,
  p: Pick<TripPayment, 'from' | 'to' | 'amount' | 'method' | 'note'>,
  label: string,
): Promise<void> {
  await addDoc(sub(tripId, 'payments'), {
    ...p,
    date: serverTimestamp(),
    createdBy: actor.uid,
  });
  logActivity(tripId, actor, 'payment', label);
}

export async function deletePayment(tripId: string, paymentId: string): Promise<void> {
  await deleteDoc(subDoc(tripId, 'payments', paymentId));
}

// ---------------------------------------------------------------- comments & presence

export async function addComment(tripId: string, actor: Actor, targetId: string, text: string): Promise<void> {
  await addDoc(sub(tripId, 'comments'), {
    targetId,
    authorId: actor.uid,
    authorName: actor.name,
    text: text.trim().slice(0, 500),
    ts: serverTimestamp(),
  });
}

export async function deleteComment(tripId: string, commentId: string): Promise<void> {
  await deleteDoc(subDoc(tripId, 'comments', commentId));
}

export async function heartbeat(tripId: string, actor: Actor, view: string): Promise<void> {
  await setDoc(subDoc(tripId, 'presence', actor.uid), { name: actor.name, view, lastSeen: serverTimestamp() });
}

// ---------------------------------------------------------------- helpers

async function versionedUpdate(ref: DocumentReference, expectedVersion: number, data: Record<string, unknown>) {
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('This item was deleted by someone else.');
    const current = (snap.data().version as number | undefined) ?? 1;
    if (current !== expectedVersion) throw new ConflictError(current);
    tx.update(ref, { ...data, version: current + 1 });
  });
}
