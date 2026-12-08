import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { Expense, Member, Payment } from '../types';
import { allocate, rotateBySeed } from './allocate';
import { defaultParticipants, isOnTripAt, resolveParticipants } from './eligibility';
import { computeShares, validateWeights } from './split';
import { balanceTimeline, computeLedger, netBalances } from './balances';
import { settle, zeroSumGroups } from './settle';
import { analyzeTrip, explainBalance } from './analytics';

const DAY = 86_400_000;
const T0 = Date.UTC(2025, 0, 1, 0, 0); // Day 1, 00:00 UTC
const day = (n: number, hour = 12) => T0 + (n - 1) * DAY + hour * 3_600_000;
const utcDay = (t: number) => new Date(t).toISOString().slice(0, 10);

const member = (id: string, joinDay = 1, leaveDay: number | null = null): Member => ({
  id,
  name: id,
  role: id === 'aman' ? 'admin' : 'member',
  joinedAt: joinDay === 1 ? T0 : day(joinDay, 9),
  leftAt: leaveDay === null ? null : day(leaveDay, 9),
});

let seq = 0;
const expense = (partial: Partial<Expense> & Pick<Expense, 'amount' | 'paidBy'>): Expense => ({
  id: `e${++seq}`,
  title: 'Expense',
  category: 'other',
  date: day(1),
  splitType: 'equal',
  participantMode: 'everyone',
  participants: [],
  ...partial,
});

const sumValues = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);

describe('allocate (rounding)', () => {
  it('splits 100 paise three ways so the total is exact', () => {
    const parts = allocate(100, [
      ['a', 1],
      ['b', 1],
      ['c', 1],
    ]);
    expect([...parts.values()].sort()).toEqual([33, 33, 34]);
    expect(sumValues(parts)).toBe(100);
  });

  it('respects weights', () => {
    const parts = allocate(1000, [
      ['a', 1],
      ['b', 3],
    ]);
    expect(parts.get('a')).toBe(250);
    expect(parts.get('b')).toBe(750);
  });

  it('rejects bad input', () => {
    expect(() => allocate(10.5, [['a', 1]])).toThrow();
    expect(() => allocate(10, [])).toThrow();
    expect(() => allocate(10, [['a', 0]])).toThrow();
    expect(() => allocate(-1, [['a', 1]])).toThrow();
    expect(allocate(0, []).size).toBe(0);
  });

  it('always sums to the total (property)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1e12 }),
        fc.array(fc.integer({ min: 1, max: 1e6 }), { minLength: 1, maxLength: 30 }),
        (total, weights) => {
          const parts = allocate(
            total,
            weights.map((w, i) => [`p${i}`, w] as const),
          );
          expect(sumValues(parts)).toBe(total);
          for (const v of parts.values()) expect(Number.isInteger(v) && v >= 0).toBe(true);
        },
      ),
    );
  });

  it('rotation is deterministic and a permutation', () => {
    const ids = ['a', 'b', 'c', 'd'];
    expect(rotateBySeed(ids, 'x')).toEqual(rotateBySeed(ids, 'x'));
    expect([...rotateBySeed(ids, 'seed')].sort()).toEqual(ids);
    expect(rotateBySeed([], 's')).toEqual([]);
  });
});

describe('eligibility (late joiner / early leaver)', () => {
  const members = [member('aman'), member('riya'), member('neha', 4), member('karan', 1, 5)];

  it('knows who is on the trip at a time', () => {
    expect(isOnTripAt(members[2], day(2))).toBe(false);
    expect(isOnTripAt(members[2], day(4, 10))).toBe(true);
    expect(isOnTripAt(members[3], day(4))).toBe(true);
    expect(isOnTripAt(members[3], day(5, 9))).toBe(false); // leftAt is exclusive
  });

  it('defaults new expenses to people present at that date', () => {
    expect(defaultParticipants(members, day(2))).toEqual(['aman', 'riya', 'karan']);
    expect(defaultParticipants(members, day(6))).toEqual(['aman', 'riya', 'neha']);
  });

  it('drops a selected late joiner unless the admin explicitly includes them', () => {
    const e = { date: day(2), participantMode: 'selected' as const, participants: ['aman', 'neha'] };
    expect(resolveParticipants(e, members)).toEqual({
      effective: ['aman'],
      excluded: [{ id: 'neha', reason: 'not-joined-yet' }],
    });
    expect(resolveParticipants({ ...e, explicitIncludes: ['neha'] }, members).effective).toEqual(['aman', 'neha']);
  });

  it('explicit include works even when not in the selected list', () => {
    const e = {
      date: day(2),
      participantMode: 'everyone' as const,
      participants: [],
      explicitIncludes: ['neha'],
    };
    expect(resolveParticipants(e, members).effective).toEqual(['aman', 'riya', 'karan', 'neha'].sort((a, b) => members.findIndex((m) => m.id === a) - members.findIndex((m) => m.id === b)));
  });

  it('reports unknown members', () => {
    const e = { date: day(2), participantMode: 'selected' as const, participants: ['ghost', 'aman', 'aman'] };
    expect(resolveParticipants(e, members)).toEqual({
      effective: ['aman'],
      excluded: [{ id: 'ghost', reason: 'unknown-member' }],
    });
  });
});

describe('computeShares', () => {
  const members = [member('a'), member('b'), member('c'), member('d', 3)];

  it('equal split only among selected people', () => {
    const { shares } = computeShares(
      expense({ amount: 1000, paidBy: 'a', participantMode: 'selected', participants: ['a', 'b'] }),
      members,
    );
    expect(Object.fromEntries(shares)).toEqual({ a: 500, b: 500 });
  });

  it('exact split keeps the entered amounts', () => {
    const { shares } = computeShares(
      expense({
        amount: 1000,
        paidBy: 'a',
        splitType: 'exact',
        participantMode: 'selected',
        participants: ['a', 'b', 'c'],
        weights: { a: 100, b: 300, c: 600 },
      }),
      members,
    );
    expect(Object.fromEntries(shares)).toEqual({ a: 100, b: 300, c: 600 });
  });

  it('percent and shares splits always total the amount', () => {
    const pct = computeShares(
      expense({
        amount: 999,
        paidBy: 'a',
        splitType: 'percent',
        participantMode: 'selected',
        participants: ['a', 'b', 'c'],
        weights: { a: 3333, b: 3333, c: 3334 },
      }),
      members,
    );
    expect(sumValues(pct.shares)).toBe(999);
    const sh = computeShares(
      expense({
        amount: 1001,
        paidBy: 'a',
        splitType: 'shares',
        participantMode: 'selected',
        participants: ['a', 'b'],
        weights: { a: 2, b: 1 },
      }),
      members,
    );
    expect(Object.fromEntries(sh.shares)).toEqual({ a: 667, b: 334 });
  });

  it('rescales when a weighted participant is excluded by the date rule', () => {
    const r = computeShares(
      expense({
        amount: 900,
        date: day(1),
        paidBy: 'a',
        splitType: 'shares',
        participantMode: 'selected',
        participants: ['a', 'b', 'd'],
        weights: { a: 1, b: 2, d: 3 },
      }),
      members,
    );
    expect(Object.fromEntries(r.shares)).toEqual({ a: 300, b: 600 });
    expect(r.rescaled).toBe(true);
  });

  it('falls back to equal if every weighted person is excluded', () => {
    const r = computeShares(
      expense({
        amount: 100,
        date: day(1),
        paidBy: 'a',
        splitType: 'exact',
        participantMode: 'selected',
        participants: ['a', 'd'],
        weights: { d: 100 },
      }),
      members,
    );
    expect(Object.fromEntries(r.shares)).toEqual({ a: 100 });
  });

  it('payer carries the cost if nobody is eligible', () => {
    const r = computeShares(
      expense({ amount: 500, date: day(1), paidBy: 'a', participantMode: 'selected', participants: ['d'] }),
      members,
    );
    expect(Object.fromEntries(r.shares)).toEqual({ a: 500 });
  });
});

describe('validateWeights', () => {
  it('checks each split type', () => {
    expect(validateWeights('equal', 100, ['a'], {}).ok).toBe(true);
    expect(validateWeights('equal', 0, ['a'], {}).ok).toBe(false);
    expect(validateWeights('equal', 100, [], {}).ok).toBe(false);
    expect(validateWeights('exact', 100, ['a', 'b'], { a: 40, b: 60 }).ok).toBe(true);
    expect(validateWeights('exact', 100, ['a', 'b'], { a: 40, b: 50 })).toMatchObject({ ok: false, remaining: 10 });
    expect(validateWeights('exact', 100, ['a', 'b'], { a: 40, b: 70 })).toMatchObject({ ok: false, remaining: -10 });
    expect(validateWeights('percent', 100, ['a', 'b'], { a: 5000, b: 5000 }).ok).toBe(true);
    expect(validateWeights('percent', 100, ['a', 'b'], { a: 5000 }).ok).toBe(false);
    expect(validateWeights('shares', 100, ['a', 'b'], { a: 0, b: 0 }).ok).toBe(false);
    expect(validateWeights('shares', 100, ['a', 'b'], { a: 1.5 }).ok).toBe(false);
  });
});

describe('settle', () => {
  const asMap = (o: Record<string, number>) => new Map(Object.entries(o));

  it('simplifies circular debts A→B→C→A to nothing', () => {
    // A owes B 100, B owes C 100, C owes A 100: every net balance is 0.
    const members = [member('A'), member('B'), member('C')];
    const pair = (from: string, to: string) =>
      expense({ amount: 100, paidBy: to, participantMode: 'selected', participants: [from] });
    const balances = netBalances(members, [pair('A', 'B'), pair('B', 'C'), pair('C', 'A')]);
    expect(settle(balances).transfers).toEqual([]);
  });

  it('uses fewer transfers than greedy when zero-sum groups exist', () => {
    // Plain greedy (largest debtor pays largest creditor) needs 4 payments:
    // c->a 8, d->b 6, e->a 3, e->b 2. The optimum splits the group into
    // {+8, -8} and {+11, -6, -5}: 1 + 2 = 3 payments.
    const plan = settle(asMap({ a: 11, b: 8, c: -8, d: -6, e: -5 }));
    expect(plan.method).toBe('optimal');
    expect(plan.transfers).toHaveLength(3);
    expect(plan.transfers).toContainEqual({ from: 'c', to: 'b', amount: 8 });
  });

  it('finds the true minimum on a tricky case', () => {
    // {+5,+5,-3,-3,-4} can't split into zero-sum groups: needs 4 transfers.
    expect(settle(asMap({ a: 5, b: 5, c: -3, d: -3, e: -4 })).transfers).toHaveLength(4);
    // {+4,+6,-4,-6}: two pairs → 2 transfers.
    expect(settle(asMap({ a: 4, b: 6, c: -4, d: -6 })).transfers).toHaveLength(2);
  });

  it('rejects balances that do not sum to zero', () => {
    expect(() => settle(asMap({ a: 1 }))).toThrow();
  });

  it('falls back to greedy for very large groups', () => {
    const big: Record<string, number> = {};
    for (let i = 0; i < 20; i++) big[`p${String(i).padStart(2, '0')}`] = i % 2 ? -(i + 1) : i + 2;
    const sum = Object.values(big).reduce((a, b) => a + b, 0);
    big.zz = -sum;
    const plan = settle(asMap(big));
    expect(plan.method).toBe('greedy');
    expect(plan.transfers.length).toBeLessThanOrEqual(20);
  });

  it('zeroSumGroups partitions correctly', () => {
    const groups = zeroSumGroups([3, -3, 2, -1, -1]);
    expect(groups).toHaveLength(2);
    for (const g of groups) expect(g.reduce((s, i) => s + [3, -3, 2, -1, -1][i], 0)).toBe(0);
  });

  it('always clears every balance and never beats the n-1 bound (property)', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: -1e7, max: 1e7 }), { minLength: 1, maxLength: 12 }), (raw) => {
        const values = [...raw, -raw.reduce((a, b) => a + b, 0)];
        const balances = new Map(values.map((v, i) => [`m${i}`, v]));
        const { transfers } = settle(balances);
        const after = new Map(balances);
        for (const t of transfers) {
          expect(t.amount).toBeGreaterThan(0);
          after.set(t.from, after.get(t.from)! + t.amount);
          after.set(t.to, after.get(t.to)! - t.amount);
        }
        for (const v of after.values()) expect(v).toBe(0);
        const nonZero = values.filter((v) => v !== 0).length;
        expect(transfers.length).toBeLessThanOrEqual(Math.max(0, nonZero - 1));
      }),
      { numRuns: 300 },
    );
  });
});

describe('ledger and edge cases from the problem statement', () => {
  it('payer is not owed their own share', () => {
    const members = [member('a'), member('b')];
    const ledger = computeLedger(members, [expense({ amount: 1000, paidBy: 'a' })]);
    expect(ledger.get('a')).toMatchObject({ paid: 1000, consumed: 500, net: 500 });
    expect(ledger.get('b')).toMatchObject({ paid: 0, consumed: 500, net: -500 });
  });

  it('expense among some people only affects them', () => {
    const members = [member('a'), member('b'), member('c')];
    const b = netBalances(members, [
      expense({ amount: 600, paidBy: 'a', participantMode: 'selected', participants: ['a', 'b'] }),
    ]);
    expect(b.get('c')).toBe(0);
  });

  it('early leaver is not charged after leaving, even for pre-entered fixed costs', () => {
    const members = [member('a'), member('b'), member('c', 1, 3)];
    const hotelNight3 = expense({
      amount: 3000,
      date: day(3, 20),
      paidBy: 'a',
      isFixed: true,
      participantMode: 'selected',
      participants: ['a', 'b', 'c'],
    });
    const b = netBalances(members, [hotelNight3]);
    expect(b.get('c')).toBe(0);
    expect(b.get('b')).toBe(-1500);
  });

  it('recorded payments reduce balances', () => {
    const members = [member('a'), member('b')];
    const payments: Payment[] = [{ id: 'p1', from: 'b', to: 'a', amount: 300, date: day(2) }];
    const b = netBalances(members, [expense({ amount: 1000, paidBy: 'a' })], payments);
    expect(b.get('b')).toBe(-200);
    expect(b.get('a')).toBe(200);
  });

  it('asOf limits the ledger to a point in time', () => {
    const members = [member('a'), member('b')];
    const es = [expense({ amount: 100, paidBy: 'a', date: day(1) }), expense({ amount: 100, paidBy: 'a', date: day(3) })];
    expect(netBalances(members, es, [], { asOf: day(2) }).get('a')).toBe(50);
  });

  it('balances always sum to zero (property)', () => {
    const ids = ['a', 'b', 'c', 'd', 'e'];
    const members = ids.map((id, i) => member(id, 1 + i, i === 2 ? 5 : null));
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            amount: fc.integer({ min: 1, max: 1e7 }),
            payer: fc.constantFrom(...ids),
            dayN: fc.integer({ min: 1, max: 7 }),
            subset: fc.subarray(ids),
            type: fc.constantFrom('equal', 'shares') as fc.Arbitrary<'equal' | 'shares'>,
          }),
          { maxLength: 25 },
        ),
        (rows) => {
          const es = rows.map((r) =>
            expense({
              amount: r.amount,
              paidBy: r.payer,
              date: day(r.dayN),
              splitType: r.type,
              participantMode: r.subset.length ? 'selected' : 'everyone',
              participants: r.subset,
              weights: Object.fromEntries(r.subset.map((id, i) => [id, i + 1])),
            }),
          );
          const b = netBalances(members, es);
          expect(sumValues(b)).toBe(0);
          const timeline = balanceTimeline(members, es);
          if (timeline.length) {
            expect(Object.values(timeline.at(-1)!.balances).reduce((x, y) => x + y, 0)).toBe(0);
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe('Rajasthan sample scenario (problem statement section 9)', () => {
  const members: Member[] = [member('aman'), member('riya'), member('karan'), member('neha', 4)];
  const expenses: Expense[] = [
    expense({
      id: 'hotel',
      title: 'Jaipur hotel',
      category: 'stay',
      amount: 900_000,
      date: day(1, 14),
      paidBy: 'aman',
      isFixed: true,
      participantMode: 'selected',
      participants: ['aman', 'riya', 'karan'],
    }),
    expense({
      id: 'dinner',
      title: 'Dinner in Jaipur',
      category: 'food',
      amount: 240_000,
      date: day(2, 20),
      paidBy: 'riya',
      participantMode: 'everyone',
    }),
    expense({
      id: 'scooter',
      title: 'Scooter rental',
      category: 'transport',
      amount: 120_000,
      date: day(4, 11),
      paidBy: 'karan',
      participantMode: 'everyone',
    }),
  ];

  it('does not charge Neha for the Day 2 dinner or the hotel', () => {
    const ledger = computeLedger(members, expenses);
    expect(ledger.get('neha')).toMatchObject({ paid: 0, consumed: 30_000, net: -30_000 });
    const why = explainBalance('neha', members, expenses);
    expect(why.find((l) => l.id === 'dinner')?.note).toMatch(/joined after/);
  });

  it('computes exact balances', () => {
    expect(Object.fromEntries(netBalances(members, expenses))).toEqual({
      aman: 490_000,
      riya: -170_000,
      karan: -290_000,
      neha: -30_000,
    });
  });

  it('produces a minimal settlement', () => {
    const plan = settle(netBalances(members, expenses));
    expect(plan.transfers).toEqual([
      { from: 'karan', to: 'aman', amount: 290_000 },
      { from: 'riya', to: 'aman', amount: 170_000 },
      { from: 'neha', to: 'aman', amount: 30_000 },
    ]);
  });

  it('analytics: totals, categories, days, paid vs consumed', () => {
    const a = analyzeTrip(members, expenses, [], { dayKey: utcDay });
    expect(a.total).toBe(1_260_000);
    expect(a.byCategory).toEqual([
      { category: 'stay', amount: 900_000 },
      { category: 'food', amount: 240_000 },
      { category: 'transport', amount: 120_000 },
    ]);
    expect(a.byDay.map((d) => d.day)).toEqual(['2025-01-01', '2025-01-02', '2025-01-04']);
    expect(a.perPerson.find((p) => p.id === 'aman')).toMatchObject({ paid: 900_000, consumed: 410_000 });
    expect(a.largestExpense?.id).toBe('hotel');
    expect(a.consumptionByCategory.neha).toEqual({ transport: 30_000 });
    expect(a.dailyAveragePerPerson.neha).toBeGreaterThan(0);
  });
});

describe('explainBalance and timeline details', () => {
  const members = [member('a'), member('b'), member('c', 1, 2)];
  const es = [
    expense({ id: 'x1', title: 'Lunch', amount: 900, paidBy: 'a', date: day(1) }),
    expense({ id: 'x2', title: 'Taxi', amount: 600, paidBy: 'b', date: day(3) }),
    expense({ id: 'x3', title: 'Not mine', amount: 100, paidBy: 'b', date: day(1), participantMode: 'selected', participants: ['b'] }),
  ];
  const pays: Payment[] = [
    { id: 'p1', from: 'b', to: 'a', amount: 100, date: day(4) },
    { id: 'p2', from: 'a', to: 'a', amount: 5, date: day(4) },
  ];

  it('explains each line of a balance', () => {
    const lines = explainBalance('a', members, es, pays);
    expect(lines.map((l) => [l.id, l.delta])).toEqual([
      ['x1', 600],
      ['x2', -300],
      ['p1', -100],
    ]);
    expect(lines[0].note).toMatch(/Paid 900, own share 300/);
    const c = explainBalance('c', members, es, pays);
    expect(c.find((l) => l.id === 'x2')?.note).toMatch(/had left/);
    expect(explainBalance('b', members, es, pays).find((l) => l.id === 'p1')?.delta).toBe(100);
  });

  it('timeline includes payments and self-payments are ignored by the ledger', () => {
    const t = balanceTimeline(members, es, pays);
    expect(t).toHaveLength(5);
    expect(t.at(-1)!.balances.a).toBe(netBalances(members, es, pays.slice(0, 1)).get('a'));
    expect(netBalances(members, es, pays).get('a')).toBe(200);
  });

  it('analytics handle empty trips and default day keys', () => {
    const empty = analyzeTrip(members, []);
    expect(empty.total).toBe(0);
    expect(empty.largestExpense).toBeNull();
    expect(empty.byDay).toEqual([]);
    const withStops = analyzeTrip(members, [{ ...es[0], stopId: 's1' }, es[1]]);
    expect(withStops.byStop).toEqual([
      { stopId: 's1', amount: 900 },
      { stopId: null, amount: 600 },
    ]);
    expect(withStops.byDay[0].day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('ledger tolerates expenses paid by someone not in the member list', () => {
    const l = computeLedger(members, [expense({ amount: 100, paidBy: 'ghost' })]);
    expect(l.get('ghost')?.paid).toBe(100);
  });
});
