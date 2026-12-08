import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';
import type { Millis, Stop, TravelMode } from '../types';

/**
 * Stops are ordered by a fractional-index key. Inserting a stop between two
 * others only writes the new stop, so two people editing the route at the
 * same time never overwrite each other's ordering. Equal keys (two people
 * inserting at the same spot at the same moment) fall back to id order, so
 * every client still sees the same route.
 */
export function sortStops<T extends Pick<Stop, 'id' | 'order'>>(stops: readonly T[]): T[] {
  return [...stops].sort((a, b) =>
    a.order < b.order ? -1 : a.order > b.order ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
}

/** Order key for a new stop placed at `index` in an already sorted list. */
export function orderKeyAt(sorted: ReadonlyArray<Pick<Stop, 'order'>>, index: number): string {
  const i = Math.max(0, Math.min(index, sorted.length));
  const before = i > 0 ? sorted[i - 1].order : null;
  const after = i < sorted.length ? sorted[i].order : null;
  if (before !== null && after !== null && before >= after) {
    // Duplicate keys from a concurrent insert: place right after `before`.
    return generateKeyBetween(before, null);
  }
  return generateKeyBetween(before, after);
}

/** Order key for moving the stop at `from` to position `to` in a sorted list. */
export function orderKeyForMove(sorted: ReadonlyArray<Pick<Stop, 'id' | 'order'>>, from: number, to: number): string {
  const without = sorted.filter((_, i) => i !== from);
  return orderKeyAt(without, to);
}

/** Evenly spaced keys for seeding a new route. */
export function initialOrderKeys(count: number): string[] {
  return generateNKeysBetween(null, null, count);
}

export interface Leg {
  from: Stop;
  to: Stop;
  mode: TravelMode;
  /** Straight-line distance in km, when both stops have coordinates. */
  distanceKm: number | null;
  /** Rough travel time estimate in minutes based on mode and distance. */
  estimatedMinutes: number | null;
  /** Planned duration from departure to arrival, in minutes, when both are set. */
  plannedMinutes: number | null;
}

/** Typical door-to-door average speeds (km/h) and road/air detour factors. */
export const MODE_PROFILE: Record<TravelMode, { speed: number; detour: number; overheadMin: number }> = {
  car: { speed: 55, detour: 1.3, overheadMin: 0 },
  bus: { speed: 40, detour: 1.35, overheadMin: 15 },
  train: { speed: 60, detour: 1.25, overheadMin: 30 },
  flight: { speed: 700, detour: 1.05, overheadMin: 150 },
  bike: { speed: 40, detour: 1.3, overheadMin: 0 },
  walk: { speed: 4.5, detour: 1.25, overheadMin: 0 },
};

export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function estimateMinutes(distanceKm: number, mode: TravelMode): number {
  const p = MODE_PROFILE[mode];
  return Math.round(((distanceKm * p.detour) / p.speed) * 60 + p.overheadMin);
}

export function buildLegs(sortedStops: readonly Stop[]): Leg[] {
  const legs: Leg[] = [];
  for (let i = 0; i < sortedStops.length - 1; i++) {
    const from = sortedStops[i];
    const to = sortedStops[i + 1];
    const hasCoords = from.lat != null && from.lng != null && to.lat != null && to.lng != null;
    const distanceKm = hasCoords
      ? haversineKm({ lat: from.lat!, lng: from.lng! }, { lat: to.lat!, lng: to.lng! }) * MODE_PROFILE[from.modeToNext].detour
      : null;
    legs.push({
      from,
      to,
      mode: from.modeToNext,
      distanceKm: distanceKm === null ? null : Math.round(distanceKm),
      estimatedMinutes:
        distanceKm === null
          ? null
          : estimateMinutes(distanceKm / MODE_PROFILE[from.modeToNext].detour, from.modeToNext),
      plannedMinutes:
        from.departAt != null && to.arriveAt != null ? Math.round((to.arriveAt - from.departAt) / 60_000) : null,
    });
  }
  return legs;
}

/** Duration of stay at a stop in minutes, or null when times are missing. */
export function stayMinutes(stop: Pick<Stop, 'arriveAt' | 'departAt'>): number | null {
  if (stop.arriveAt == null || stop.departAt == null) return null;
  return Math.round((stop.departAt - stop.arriveAt) / 60_000);
}

export type RouteIssue =
  | { kind: 'depart-before-arrive'; stopId: string }
  | { kind: 'overlap'; fromId: string; toId: string }
  | { kind: 'outside-trip'; stopId: string };

/** Non-blocking warnings about the planned timeline. */
export function validateRoute(
  sortedStops: readonly Stop[],
  trip?: { startDate: Millis; endDate: Millis },
): RouteIssue[] {
  const issues: RouteIssue[] = [];
  sortedStops.forEach((s, i) => {
    if (s.arriveAt != null && s.departAt != null && s.departAt < s.arriveAt) {
      issues.push({ kind: 'depart-before-arrive', stopId: s.id });
    }
    const next = sortedStops[i + 1];
    if (next && s.departAt != null && next.arriveAt != null && next.arriveAt < s.departAt) {
      issues.push({ kind: 'overlap', fromId: s.id, toId: next.id });
    }
    if (trip) {
      const DAY = 86_400_000;
      const times = [s.arriveAt, s.departAt].filter((t): t is number => t != null);
      if (times.some((t) => t < trip.startDate || t >= trip.endDate + DAY)) {
        issues.push({ kind: 'outside-trip', stopId: s.id });
      }
    }
  });
  return issues;
}

export function formatDuration(minutes: number): string {
  if (minutes < 0) return '—';
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  const m = minutes % 60;
  if (d > 0) return h ? `${d}d ${h}h` : `${d}d`;
  if (h > 0) return m ? `${h}h ${m}m` : `${h}h`;
  return `${m}m`;
}
