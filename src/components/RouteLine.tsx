import type { TravelMode } from '@/domain';
import { MODE_META } from './ui/meta';
import { cn } from '@/lib/utils';

/**
 * Compact horizontal transit-line view of a route: stop dots joined by legs
 * coloured by travel mode. Used in headers and trip cards.
 */
export function RouteLine({
  stops,
  className,
  max = 6,
}: {
  stops: ReadonlyArray<{ id: string; name: string; modeToNext: TravelMode }>;
  className?: string;
  max?: number;
}) {
  if (stops.length === 0) return null;
  const shown = stops.length > max ? [...stops.slice(0, max - 1), stops[stops.length - 1]] : stops;
  const hidden = stops.length - shown.length;
  return (
    <ol className={cn('flex min-w-0 items-center', className)} aria-label={`Route: ${stops.map((s) => s.name).join(', ')}`}>
      {shown.map((s, i) => {
        const last = i === shown.length - 1;
        const meta = MODE_META[s.modeToNext];
        return (
          <li key={s.id} className={cn('flex min-w-0 items-center', !last && 'flex-1')}>
            <span className="flex min-w-0 flex-col items-center">
              <span
                className={cn(
                  'block size-2.5 shrink-0 rounded-full border-2 bg-surface',
                  i === 0 || last ? 'border-text' : 'border-muted',
                )}
              />
            </span>
            {!last ? (
              <span
                className="mx-0.5 h-[3px] flex-1 rounded-full"
                style={{
                  background: meta.dashed
                    ? `repeating-linear-gradient(90deg, ${meta.color} 0 5px, transparent 5px 9px)`
                    : meta.color,
                }}
                title={i === shown.length - 2 && hidden > 0 ? `${hidden} more stops` : meta.label}
              />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

export function RouteNames({ stops, className }: { stops: ReadonlyArray<{ name: string }>; className?: string }) {
  if (stops.length === 0) return null;
  return (
    <p className={cn('truncate text-sm text-muted', className)}>
      {stops.map((s) => s.name).join(' › ')}
    </p>
  );
}
