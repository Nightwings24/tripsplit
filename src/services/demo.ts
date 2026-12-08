import { collection, doc, serverTimestamp, Timestamp, updateDoc, writeBatch } from 'firebase/firestore';
import { initialOrderKeys, type Category, type TravelMode } from '@/domain';
import { db } from './firebase';
import { createTrip, logActivity, type Actor } from './tripService';

const DAY = 86_400_000;
const HOUR = 3_600_000;

/**
 * Seed the sample scenario from the problem statement (section 9) as a real
 * trip owned by the current user, so evaluators can see every feature with
 * one click: multi-stop route with mixed modes, a stop inserted mid-route,
 * a late joiner (Neha, Day 4), an early leaver (Karan, Day 6), fixed costs,
 * all split types, and a minimal settlement.
 */
export async function createDemoTrip(actor: Actor): Promise<string> {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const start = today.getTime() - 4 * DAY; // today is Day 5 of 6
  const at = (day: number, hour: number, min = 0) => start + (day - 1) * DAY + hour * HOUR + min * 60_000;

  const tripId = await createTrip(actor, {
    name: 'Rajasthan Trip',
    origin: '',
    destination: '',
    startDate: start,
    endDate: at(6, 0),
    baseCurrency: 'INR',
    budget: 6_000_000,
  });

  const batch = writeBatch(db);
  const members = collection(db, 'trips', tripId, 'members');
  const riya = doc(members);
  const karan = doc(members);
  const neha = doc(members);
  const guest = (name: string, joinedAt: number, leftAt: number | null, upiId: string | null) => ({
    name,
    role: 'member',
    joinedAt: Timestamp.fromMillis(joinedAt),
    leftAt: leftAt === null ? null : Timestamp.fromMillis(leftAt),
    upiId,
    isGuest: true,
  });
  batch.set(riya, guest('Riya', start, null, 'riya@okaxis'));
  batch.set(karan, guest('Karan', start, at(6, 8), null));
  batch.set(neha, guest('Neha', at(4, 10), null, null));

  // Route: Delhi → Jaipur → Ajmer (added on Day 3) → Pushkar → Udaipur.
  const stops: Array<{ name: string; lat: number; lng: number; arrive: number | null; depart: number | null; mode: TravelMode; notes: string }> = [
    { name: 'Delhi', lat: 28.6139, lng: 77.209, arrive: null, depart: at(1, 6, 10), mode: 'train', notes: 'Shatabdi from New Delhi station, coach C4.' },
    { name: 'Jaipur', lat: 26.9124, lng: 75.7873, arrive: at(1, 10, 40), depart: at(3, 9), mode: 'car', notes: 'Hotel near Hawa Mahal. Amber Fort on Day 2 morning.' },
    { name: 'Ajmer', lat: 26.4499, lng: 74.6399, arrive: at(3, 11, 30), depart: at(3, 16), mode: 'car', notes: 'Added on Day 3: Dargah Sharif and lunch.' },
    { name: 'Pushkar', lat: 26.4897, lng: 74.5511, arrive: at(3, 17), depart: at(5, 7), mode: 'bus', notes: 'Sunset at Savitri Mata temple. Neha joins here.' },
    { name: 'Udaipur', lat: 24.5854, lng: 73.7125, arrive: at(5, 14), depart: null, mode: 'car', notes: 'Lake Pichola boat ride.' },
  ];
  const keys = initialOrderKeys(stops.length);
  const stopIds: string[] = [];
  stops.forEach((s, i) => {
    const ref = doc(collection(db, 'trips', tripId, 'stops'));
    stopIds.push(ref.id);
    batch.set(ref, {
      name: s.name,
      order: keys[i],
      arriveAt: s.arrive === null ? null : Timestamp.fromMillis(s.arrive),
      departAt: s.depart === null ? null : Timestamp.fromMillis(s.depart),
      notes: s.notes,
      modeToNext: s.mode,
      lat: s.lat,
      lng: s.lng,
      version: 1,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
  });

  const me = actor.uid;
  type Seed = {
    title: string;
    amount: number;
    category: Category;
    date: number;
    paidBy: string;
    stop: number | null;
    mode?: 'everyone' | 'selected';
    people?: string[];
    split?: 'equal' | 'exact' | 'percent' | 'shares';
    weights?: Record<string, number>;
    fixed?: boolean;
    notes?: string;
  };
  const R = riya.id;
  const K = karan.id;
  const N = neha.id;
  const expenses: Seed[] = [
    { title: 'Jaipur hotel (2 nights)', amount: 900_000, category: 'stay', date: at(1, 12), paidBy: me, stop: 1, mode: 'selected', people: [me, R, K], fixed: true, notes: 'Booked in advance.' },
    { title: 'Shatabdi tickets', amount: 285_000, category: 'transport', date: at(1, 6), paidBy: me, stop: 0, mode: 'selected', people: [me, R, K], split: 'exact', weights: { [me]: 95_000, [R]: 95_000, [K]: 95_000 }, fixed: true },
    { title: 'Dinner at Chokhi Dhani', amount: 240_000, category: 'food', date: at(2, 20), paidBy: R, stop: 1 },
    { title: 'Amber Fort tickets', amount: 150_000, category: 'activities', date: at(2, 10), paidBy: K, stop: 1 },
    { title: 'Cab Jaipur → Ajmer → Pushkar', amount: 350_000, category: 'transport', date: at(3, 9), paidBy: K, stop: 2 },
    { title: 'Lunch in Ajmer', amount: 96_100, category: 'food', date: at(3, 13), paidBy: R, stop: 2, notes: '₹961 split 3 ways: rounding keeps the total exact.' },
    { title: 'Scooter rental', amount: 120_000, category: 'transport', date: at(4, 11), paidBy: K, stop: 3 },
    { title: 'Camel safari', amount: 320_000, category: 'activities', date: at(4, 17), paidBy: N, stop: 3, split: 'shares', mode: 'selected', people: [me, R, K, N], weights: { [me]: 1, [R]: 1, [K]: 2, [N]: 1 }, notes: 'Karan took the longer ride (2 shares).' },
    { title: 'Bus to Udaipur', amount: 220_000, category: 'transport', date: at(5, 7), paidBy: me, stop: 3 },
    { title: 'Bandhani dupattas', amount: 185_000, category: 'shopping', date: at(5, 18), paidBy: R, stop: 4, mode: 'selected', people: [R, N] },
    { title: 'Lake Pichola boat ride', amount: 160_000, category: 'activities', date: at(5, 17), paidBy: N, stop: 4, split: 'percent', mode: 'selected', people: [me, R, K, N], weights: { [me]: 2500, [R]: 2500, [K]: 2500, [N]: 2500 } },
    { title: 'Farewell dinner', amount: 180_000, category: 'food', date: at(6, 20), paidBy: me, stop: 4, notes: 'Karan left in the morning, so he is not charged.' },
  ];
  for (const e of expenses) {
    batch.set(doc(collection(db, 'trips', tripId, 'expenses')), {
      title: e.title,
      amount: e.amount,
      category: e.category,
      date: Timestamp.fromMillis(e.date),
      paidBy: e.paidBy,
      splitType: e.split ?? 'equal',
      participantMode: e.mode ?? 'everyone',
      participants: e.people ?? [],
      weights: e.weights ?? {},
      explicitIncludes: [],
      isFixed: Boolean(e.fixed),
      stopId: e.stop === null ? null : stopIds[e.stop],
      original: null,
      notes: e.notes ?? '',
      version: 1,
      createdBy: me,
      createdAt: serverTimestamp(),
      updatedBy: me,
      updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();
  await updateDoc(doc(db, 'trips', tripId), { isDemo: true });
  logActivity(tripId, actor, 'trip', 'loaded the Rajasthan demo: Neha joined on Day 4, Karan left on Day 6');
  return tripId;
}
