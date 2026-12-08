import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { db } from '@/services/firebase';
import {
  toActivity,
  toComment,
  toExpense,
  toMember,
  toPayment,
  toPresence,
  toStop,
  toTrip,
  type Activity,
  type Comment,
  type Presence,
  type Trip,
  type TripExpense,
  type TripMember,
  type TripPayment,
  type TripStop,
} from '@/services/models';
import { sortStops } from '@/domain';

export interface TripData {
  trip: Trip | null;
  members: TripMember[];
  stops: TripStop[];
  expenses: TripExpense[];
  payments: TripPayment[];
  activity: Activity[];
  comments: Comment[];
  presence: Presence[];
  loading: boolean;
  error: string | null;
  /** True while showing data from the offline cache that has not reached the server yet. */
  pendingWrites: boolean;
}

/**
 * Live view of one trip. Every collection is an onSnapshot listener, so a
 * change by any member shows up for everyone within a second (real-time
 * sync), and the offline cache keeps the trip usable without a connection.
 */
export function useTripData(tripId: string | undefined, uid: string | undefined): TripData {
  const [trip, setTrip] = useState<Trip | null>(null);
  const [members, setMembers] = useState<TripMember[]>([]);
  const [stops, setStops] = useState<TripStop[]>([]);
  const [expenses, setExpenses] = useState<TripExpense[]>([]);
  const [payments, setPayments] = useState<TripPayment[]>([]);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [comments, setComments] = useState<Comment[]>([]);
  const [presence, setPresence] = useState<Presence[]>([]);
  const [loaded, setLoaded] = useState({ trip: false, members: false, stops: false, expenses: false });
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!tripId || !uid) return;
    setLoaded({ trip: false, members: false, stops: false, expenses: false });
    setError(null);
    const fail = (e: { code?: string }) =>
      setError(
        e.code === 'permission-denied'
          ? 'You are not a member of this trip. Ask someone in the group for the invite link.'
          : 'Could not load this trip. Check your connection and try again.',
      );
    const coll = (name: string) => collection(db, 'trips', tripId, name);
    const map = <T,>(fn: (s: QueryDocumentSnapshot<DocumentData>) => T) => (snap: { docs: QueryDocumentSnapshot<DocumentData>[] }) =>
      snap.docs.map(fn);

    const unsubs = [
      onSnapshot(
        doc(db, 'trips', tripId),
        { includeMetadataChanges: true },
        (s) => {
          if (!s.exists()) {
            if (!s.metadata.fromCache) setError('This trip does not exist or was deleted.');
            return;
          }
          setTrip(toTrip(s));
          setPending(s.metadata.hasPendingWrites);
          setLoaded((l) => ({ ...l, trip: true }));
        },
        fail,
      ),
      onSnapshot(coll('members'), (s) => {
        setMembers(map(toMember)(s).sort((a, b) => a.joinedAt - b.joinedAt || a.name.localeCompare(b.name)));
        setLoaded((l) => ({ ...l, members: true }));
      }, fail),
      onSnapshot(coll('stops'), (s) => {
        setStops(sortStops(map(toStop)(s)));
        setLoaded((l) => ({ ...l, stops: true }));
      }, fail),
      onSnapshot(query(coll('expenses'), orderBy('date', 'desc')), (s) => {
        setExpenses(map(toExpense)(s));
        setLoaded((l) => ({ ...l, expenses: true }));
      }, fail),
      onSnapshot(query(coll('payments'), orderBy('date', 'desc')), (s) => setPayments(map(toPayment)(s)), () => undefined),
      onSnapshot(query(coll('activity'), orderBy('ts', 'desc'), limit(60)), (s) => setActivity(map(toActivity)(s)), () => undefined),
      onSnapshot(query(coll('comments'), orderBy('ts', 'asc')), (s) => setComments(map(toComment)(s)), () => undefined),
      onSnapshot(coll('presence'), (s) => setPresence(map(toPresence)(s)), () => undefined),
    ];
    return () => unsubs.forEach((u) => u());
  }, [tripId, uid]);

  const loading = !error && !(loaded.trip && loaded.members && loaded.stops && loaded.expenses);
  return { trip, members, stops, expenses, payments, activity, comments, presence, loading, error, pendingWrites: pending };
}

/** All trips the signed-in user belongs to, newest first. */
export function useMyTrips(uid: string | undefined) {
  const [trips, setTrips] = useState<Trip[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!uid) return;
    return onSnapshot(
      query(collection(db, 'trips'), where('memberIds', 'array-contains', uid)),
      (s) => setTrips(s.docs.map(toTrip).sort((a, b) => b.startDate - a.startDate)),
      () => setError('Could not load your trips. Check your connection.'),
    );
  }, [uid]);
  return { trips, error };
}

/** Members seen in the last 70 seconds, excluding me. */
export function useOnline(presence: Presence[], uid: string | undefined) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(t);
  }, []);
  return useMemo(() => presence.filter((p) => p.id !== uid && now - p.lastSeen < 70_000), [presence, uid, now]);
}
