import { useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, Polyline, TileLayer, Tooltip, CircleMarker, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { LocateFixed } from 'lucide-react';
import { buildLegs, formatDuration } from '@/domain';
import { MODE_META } from '@/components/ui/meta';
import { useTrip } from '@/features/trip/TripContext';
import { geocode } from '@/services/external';
import { setStopExtras } from '@/services/tripService';

/**
 * Route map on OpenStreetMap tiles (no API key). Legs are drawn in their
 * travel-mode colour. Stops without coordinates are geocoded once (1 request
 * per second, per the Nominatim usage policy) and cached on the stop.
 */
export default function RouteMap() {
  const { stops, trip } = useTrip();
  const [locating, setLocating] = useState(false);
  const tried = useRef(new Set<string>());
  const missing = stops.filter((s) => s.lat == null || s.lng == null);

  useEffect(() => {
    const todo = missing.filter((s) => !tried.current.has(s.id));
    if (!todo.length) return;
    let cancelled = false;
    setLocating(true);
    (async () => {
      for (const s of todo) {
        if (cancelled) break;
        tried.current.add(s.id);
        const place = await geocode(s.name);
        if (place && !cancelled) await setStopExtras(trip.id, s.id, { lat: place.lat, lng: place.lng }).catch(() => undefined);
        await new Promise((r) => setTimeout(r, 1100));
      }
      if (!cancelled) setLocating(false);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missing.map((s) => s.id).join()]);

  const located = stops.filter((s) => s.lat != null && s.lng != null);
  const legs = useMemo(() => buildLegs(stops).filter((l) => l.from.lat != null && l.to.lat != null), [stops]);

  return (
    <div className="card isolate overflow-hidden">
      <div className="relative h-[60vh] min-h-80">
        {located.length === 0 ? (
          <div className="grid h-full place-items-center p-6 text-center text-muted">
            {locating ? 'Finding your stops on the map…' : 'Add stops with known places to see the route on the map.'}
          </div>
        ) : (
          <MapContainer className="h-full w-full" center={[located[0].lat!, located[0].lng!]} zoom={6} scrollWheelZoom={false}>
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            <FitBounds points={located.map((s) => [s.lat!, s.lng!] as [number, number])} />
            {legs.map((l) => {
              const meta = MODE_META[l.mode];
              return (
                <Polyline
                  key={`${l.from.id}-${l.to.id}`}
                  positions={[
                    [l.from.lat!, l.from.lng!],
                    [l.to.lat!, l.to.lng!],
                  ]}
                  pathOptions={{ color: getComputedColor(meta.color), weight: 6, opacity: 0.9, dashArray: meta.dashed ? '8 10' : undefined }}
                >
                  <Tooltip sticky>
                    {l.from.name} → {l.to.name}: {meta.label}
                    {l.distanceKm ? `, ${l.distanceKm} km` : ''}
                    {l.estimatedMinutes ? `, about ${formatDuration(l.estimatedMinutes)}` : ''}
                  </Tooltip>
                </Polyline>
              );
            })}
            {located.map((s, i) => (
              <CircleMarker
                key={s.id}
                center={[s.lat!, s.lng!]}
                radius={8}
                pathOptions={{ color: '#1A1D3A', fillColor: '#ffffff', fillOpacity: 1, weight: 4 }}
              >
                <Tooltip direction="top" offset={[0, -8]} permanent={located.length <= 8}>
                  {i + 1}. {s.name}
                </Tooltip>
              </CircleMarker>
            ))}
          </MapContainer>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-4 py-3 text-sm">
        {Object.entries(MODE_META).map(([k, m]) => (
          <span key={k} className="inline-flex items-center gap-1.5 text-muted">
            <span className="h-1 w-5 rounded-full" style={{ background: m.color }} aria-hidden /> {m.label}
          </span>
        ))}
        {locating ? (
          <span className="ml-auto inline-flex items-center gap-1.5 text-faint">
            <LocateFixed className="size-4 animate-pulse" /> Locating stops
          </span>
        ) : null}
      </div>
    </div>
  );
}

function FitBounds({ points }: { points: Array<[number, number]> }) {
  const map = useMap();
  const key = points.map((p) => p.join(',')).join('|');
  useEffect(() => {
    if (points.length === 1) map.setView(points[0], 10);
    else if (points.length > 1) map.fitBounds(points, { padding: [40, 40] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, map]);
  return null;
}

/** Leaflet needs a concrete colour, not a CSS variable. */
function getComputedColor(cssVar: string): string {
  const name = cssVar.match(/var\((--[^)]+)\)/)?.[1];
  if (!name) return cssVar;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#4c55d4';
}
