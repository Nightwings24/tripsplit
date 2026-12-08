import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, serverTimestamp, setDoc, Timestamp, updateDoc, writeBatch, arrayUnion, deleteDoc } from 'firebase/firestore';

let env: RulesTestEnvironment;
const TRIP = 'trip1';
const CODE = 'ABC234';

const expense = (overrides: Record<string, unknown> = {}) => ({
  title: 'Dinner',
  amount: 240000,
  category: 'food',
  date: Timestamp.now(),
  paidBy: 'aman',
  splitType: 'equal',
  participantMode: 'everyone',
  participants: [],
  weights: {},
  explicitIncludes: [],
  isFixed: false,
  stopId: null,
  original: null,
  notes: '',
  version: 1,
  createdBy: 'riya',
  ...overrides,
});

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-tripsplit-rules',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});

afterAll(async () => {
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'trips', TRIP), {
      name: 'Rajasthan',
      baseCurrency: 'INR',
      status: 'active',
      joinCode: CODE,
      createdBy: 'aman',
      memberIds: ['aman', 'riya'],
      adminIds: ['aman'],
    });
    await setDoc(doc(db, 'trips', TRIP, 'members', 'aman'), { name: 'Aman', role: 'admin', joinedAt: Timestamp.now(), leftAt: null });
    await setDoc(doc(db, 'trips', TRIP, 'members', 'riya'), { name: 'Riya', role: 'member', joinedAt: Timestamp.now(), leftAt: null });
    await setDoc(doc(db, 'joinCodes', CODE), { tripId: TRIP, tripName: 'Rajasthan', createdBy: 'aman' });
    await setDoc(doc(db, 'trips', TRIP, 'expenses', 'e1'), expense({ createdBy: 'aman' }));
    await setDoc(doc(db, 'trips', TRIP, 'stops', 's1'), { name: 'Delhi', order: 'a0', modeToNext: 'train', version: 1 });
  });
});

const as = (uid: string) => env.authenticatedContext(uid).firestore();

describe('reading', () => {
  it('members can read the trip, outsiders cannot', async () => {
    await assertSucceeds(getDoc(doc(as('riya'), 'trips', TRIP)));
    await assertFails(getDoc(doc(as('mallory'), 'trips', TRIP)));
    await assertFails(getDoc(doc(as('mallory'), 'trips', TRIP, 'expenses', 'e1')));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'trips', TRIP)));
  });
});

describe('joining', () => {
  it('joins with the right code, recording the server time', async () => {
    const db = as('neha');
    const batch = writeBatch(db);
    batch.set(doc(db, 'trips', TRIP, 'members', 'neha'), {
      name: 'Neha',
      role: 'member',
      joinedAt: serverTimestamp(),
      leftAt: null,
      joinCode: CODE,
    });
    batch.update(doc(db, 'trips', TRIP), { memberIds: arrayUnion('neha'), updatedAt: serverTimestamp() });
    await assertSucceeds(batch.commit());
  });

  it('cannot join with a wrong code', async () => {
    const db = as('neha');
    const batch = writeBatch(db);
    batch.set(doc(db, 'trips', TRIP, 'members', 'neha'), { name: 'Neha', role: 'member', joinedAt: serverTimestamp(), leftAt: null, joinCode: 'WRONG1' });
    batch.update(doc(db, 'trips', TRIP), { memberIds: arrayUnion('neha') });
    await assertFails(batch.commit());
  });

  it('cannot post-date the join time to dodge earlier costs', async () => {
    const db = as('neha');
    const batch = writeBatch(db);
    batch.set(doc(db, 'trips', TRIP, 'members', 'neha'), {
      name: 'Neha',
      role: 'member',
      joinedAt: Timestamp.fromMillis(Date.now() + 86_400_000),
      leftAt: null,
      joinCode: CODE,
    });
    batch.update(doc(db, 'trips', TRIP), { memberIds: arrayUnion('neha') });
    await assertFails(batch.commit());
  });

  it('cannot join as admin or add someone else', async () => {
    const db = as('neha');
    await assertFails(updateDoc(doc(db, 'trips', TRIP), { adminIds: arrayUnion('neha'), memberIds: arrayUnion('neha') }));
    await assertFails(updateDoc(doc(db, 'trips', TRIP), { memberIds: arrayUnion('mallory') }));
  });
});

describe('admin-only actions', () => {
  it('only admins can close the trip or change roles', async () => {
    await assertFails(updateDoc(doc(as('riya'), 'trips', TRIP), { status: 'closed' }));
    await assertSucceeds(updateDoc(doc(as('aman'), 'trips', TRIP), { status: 'closed' }));
    await assertFails(updateDoc(doc(as('riya'), 'trips', TRIP, 'members', 'riya'), { role: 'admin' }));
  });

  it('members can mark themselves as left, but cannot change their join time', async () => {
    await assertSucceeds(updateDoc(doc(as('riya'), 'trips', TRIP, 'members', 'riya'), { leftAt: Timestamp.now() }));
    await assertFails(updateDoc(doc(as('riya'), 'trips', TRIP, 'members', 'riya'), { joinedAt: Timestamp.now() }));
    await assertFails(updateDoc(doc(as('riya'), 'trips', TRIP, 'members', 'aman'), { leftAt: Timestamp.now() }));
  });

  it('only admins can charge someone outside their dates (explicit includes)', async () => {
    await assertFails(setDoc(doc(as('riya'), 'trips', TRIP, 'expenses', 'e2'), expense({ explicitIncludes: ['neha'] })));
    await assertSucceeds(setDoc(doc(as('aman'), 'trips', TRIP, 'expenses', 'e2'), expense({ createdBy: 'aman', explicitIncludes: ['riya'] })));
  });
});

describe('expenses', () => {
  it('validates amounts and categories', async () => {
    const db = as('riya');
    await assertSucceeds(setDoc(doc(db, 'trips', TRIP, 'expenses', 'ok'), expense()));
    await assertFails(setDoc(doc(db, 'trips', TRIP, 'expenses', 'neg'), expense({ amount: -5 })));
    await assertFails(setDoc(doc(db, 'trips', TRIP, 'expenses', 'float'), expense({ amount: 10.5 })));
    await assertFails(setDoc(doc(db, 'trips', TRIP, 'expenses', 'cat'), expense({ category: 'bribes' })));
    await assertFails(setDoc(doc(db, 'trips', TRIP, 'expenses', 'spoof'), expense({ createdBy: 'aman' })));
  });

  it('rejects an edit based on a stale version (no lost updates)', async () => {
    const db = as('riya');
    await assertSucceeds(updateDoc(doc(db, 'trips', TRIP, 'expenses', 'e1'), { title: 'Dinner (edited)', version: 2 }));
    // A second editor still holding version 1 cannot overwrite.
    await assertFails(updateDoc(doc(as('aman'), 'trips', TRIP, 'expenses', 'e1'), { title: 'Stale edit', version: 2 }));
  });

  it('closed trips are read-only', async () => {
    await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'trips', TRIP), { status: 'closed' }));
    await assertFails(setDoc(doc(as('riya'), 'trips', TRIP, 'expenses', 'late'), expense()));
    await assertFails(updateDoc(doc(as('riya'), 'trips', TRIP, 'stops', 's1'), { modeToNext: 'bus', name: 'Delhi', version: 2 }));
  });

  it('only the creator or an admin can delete', async () => {
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'trips', TRIP, 'expenses', 'r1'), expense()));
    await assertFails(deleteDoc(doc(as('riya'), 'trips', TRIP, 'expenses', 'e1')));
    await assertSucceeds(deleteDoc(doc(as('riya'), 'trips', TRIP, 'expenses', 'r1')));
    await assertSucceeds(deleteDoc(doc(as('aman'), 'trips', TRIP, 'expenses', 'e1')));
  });
});

describe('route', () => {
  it('rejects unknown travel modes', async () => {
    const db = as('riya');
    await assertFails(setDoc(doc(db, 'trips', TRIP, 'stops', 's2'), { name: 'Jaipur', order: 'a1', modeToNext: 'teleport', version: 1 }));
    await assertSucceeds(setDoc(doc(db, 'trips', TRIP, 'stops', 's2'), { name: 'Jaipur', order: 'a1', modeToNext: 'bus', version: 1 }));
  });
});
