/**
 * Calls to free, key-less public APIs. Every call has a timeout and returns
 * null on failure, so the core app never depends on them.
 */

async function fetchJson<T>(url: string, timeoutMs = 6000): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export interface Place {
  name: string;
  label: string;
  lat: number;
  lng: number;
}

const geoCache = new Map<string, Place[]>();

/** Place search via OpenStreetMap Nominatim (usage policy: light, cached use). */
export async function searchPlaces(query: string): Promise<Place[]> {
  const q = query.trim();
  if (q.length < 3) return [];
  const key = q.toLowerCase();
  const cached = geoCache.get(key);
  if (cached) return cached;
  const data = await fetchJson<Array<{ lat: string; lon: string; display_name: string; name?: string }>>(
    `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(q)}`,
  );
  const places = (data ?? []).map((d) => ({
    name: d.name || d.display_name.split(',')[0],
    label: d.display_name,
    lat: Number(d.lat),
    lng: Number(d.lon),
  }));
  if (data) geoCache.set(key, places);
  return places;
}

export async function geocode(name: string): Promise<Place | null> {
  return (await searchPlaces(name))[0] ?? null;
}

const fxCache = new Map<string, { rate: number; at: number }>();

/**
 * Exchange rate: 1 `from` = rate `to`. Uses the free Frankfurter API (ECB
 * rates). Returns null if unavailable; the user can then type a rate.
 */
export async function fetchRate(from: string, to: string): Promise<number | null> {
  if (from === to) return 1;
  const key = `${from}>${to}`;
  const hit = fxCache.get(key);
  if (hit && Date.now() - hit.at < 6 * 3_600_000) return hit.rate;
  const data = await fetchJson<{ rates?: Record<string, number> }>(
    `https://api.frankfurter.dev/v1/latest?base=${encodeURIComponent(from)}&symbols=${encodeURIComponent(to)}`,
  );
  const rate = data?.rates?.[to];
  if (!rate) return null;
  fxCache.set(key, { rate, at: Date.now() });
  return rate;
}
