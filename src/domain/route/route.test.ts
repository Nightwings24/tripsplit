import { describe, expect, it } from 'vitest';
import type { Stop } from '../types';
import {
  buildLegs,
  estimateMinutes,
  formatDuration,
  haversineKm,
  initialOrderKeys,
  orderKeyAt,
  orderKeyForMove,
  sortStops,
  stayMinutes,
  validateRoute,
} from './route';

const H = 3_600_000;
const stop = (id: string, order: string, extra: Partial<Stop> = {}): Stop => ({
  id,
  name: id,
  order,
  arriveAt: null,
  departAt: null,
  modeToNext: 'car',
  ...extra,
});

describe('route ordering', () => {
  const [k1, k2, k3] = initialOrderKeys(3);
  const route = sortStops([stop('udaipur', k3), stop('delhi', k1), stop('jaipur', k2)]);

  it('sorts by order key', () => {
    expect(route.map((s) => s.id)).toEqual(['delhi', 'jaipur', 'udaipur']);
  });

  it('inserts a stop between two existing stops (Ajmer between Jaipur and Pushkar)', () => {
    const ajmer = stop('ajmer', orderKeyAt(route, 2));
    expect(sortStops([...route, ajmer]).map((s) => s.id)).toEqual(['delhi', 'jaipur', 'ajmer', 'udaipur']);
  });

  it('inserts at the start and end', () => {
    const first = stop('first', orderKeyAt(route, 0));
    const last = stop('last', orderKeyAt(route, 99));
    expect(sortStops([last, ...route, first]).map((s) => s.id)).toEqual(['first', 'delhi', 'jaipur', 'udaipur', 'last']);
  });

  it('two people inserting at the same spot still converge to one order', () => {
    const key = orderKeyAt(route, 1);
    const a = stop('x-from-alice', key);
    const b = stop('y-from-bob', key);
    const view1 = sortStops([...route, a, b]).map((s) => s.id);
    const view2 = sortStops([b, ...route, a]).map((s) => s.id);
    expect(view1).toEqual(view2);
    // A third insert between the duplicate keys still works.
    const sorted = sortStops([...route, a, b]);
    const c = stop('z', orderKeyAt(sorted, 2));
    expect(sortStops([...sorted, c]).length).toBe(6);
  });

  it('moves a stop', () => {
    const moved = { ...route[0], order: orderKeyForMove(route, 0, 2) };
    expect(sortStops([moved, route[1], route[2]]).map((s) => s.id)).toEqual(['jaipur', 'udaipur', 'delhi']);
  });
});

describe('legs and timing', () => {
  const delhi = { lat: 28.6139, lng: 77.209 };
  const jaipur = { lat: 26.9124, lng: 75.7873 };

  it('haversine distance Delhi to Jaipur is about 235 km', () => {
    expect(Math.round(haversineKm(delhi, jaipur))).toBeGreaterThan(225);
    expect(Math.round(haversineKm(delhi, jaipur))).toBeLessThan(245);
  });

  it('builds one leg per consecutive pair with its own mode', () => {
    const stops = [
      stop('d', 'a0', { ...delhi, modeToNext: 'train', departAt: 10 * H }),
      stop('j', 'a1', { ...jaipur, modeToNext: 'car', arriveAt: 15 * H }),
      stop('p', 'a2'),
    ];
    const legs = buildLegs(stops);
    expect(legs).toHaveLength(2);
    expect(legs[0].mode).toBe('train');
    expect(legs[0].plannedMinutes).toBe(300);
    expect(legs[0].distanceKm).toBeGreaterThan(250);
    expect(legs[0].estimatedMinutes).toBeGreaterThan(200);
    expect(legs[1].distanceKm).toBeNull();
  });

  it('estimates longer times for slower modes', () => {
    expect(estimateMinutes(100, 'walk')).toBeGreaterThan(estimateMinutes(100, 'car'));
  });

  it('computes stay duration and formats durations', () => {
    expect(stayMinutes({ arriveAt: 0, departAt: 26 * H })).toBe(1560);
    expect(stayMinutes({ arriveAt: null, departAt: 1 })).toBeNull();
    expect(formatDuration(1560)).toBe('1d 2h');
    expect(formatDuration(1440)).toBe('1d');
    expect(formatDuration(90)).toBe('1h 30m');
    expect(formatDuration(60)).toBe('1h');
    expect(formatDuration(5)).toBe('5m');
    expect(formatDuration(-1)).toBe('—');
  });

  it('flags timeline problems', () => {
    const issues = validateRoute(
      [
        stop('a', 'a0', { arriveAt: 5 * H, departAt: 2 * H }),
        stop('b', 'a1', { arriveAt: 1 * H }),
        stop('c', 'a2', { arriveAt: 1000 * H }),
      ],
      { startDate: 0, endDate: 48 * H },
    );
    expect(issues.map((i) => i.kind).sort()).toEqual(['depart-before-arrive', 'outside-trip', 'overlap']);
  });
});
