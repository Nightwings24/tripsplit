import { useEffect, useState, type ReactNode } from 'react';
import { ExternalLink, RefreshCw, Sparkles, UtensilsCrossed, Landmark, Lightbulb } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/misc';
import { Sheet } from '@/components/ui/Sheet';
import { MODE_META } from '@/components/ui/meta';
import { useTrip } from '@/features/trip/TripContext';
import { aiEnabled, AiUnavailableError, generateStopGuide } from '@/services/ai';
import { setStopExtras } from '@/services/tripService';
import type { StopGuide, TripStop } from '@/services/models';
import { relativeTime } from '@/lib/utils';

/**
 * Gemini-powered guide for a stop: places, local food, practical tips.
 * Cached on the stop so the whole group sees it without new AI calls.
 */
export function StopGuideSheet({ stop, onClose }: { stop: TripStop | null; onClose: () => void }) {
  const { trip, stops } = useTrip();
  const [guide, setGuide] = useState<StopGuide | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [error, setError] = useState('');

  const index = stop ? stops.findIndex((s) => s.id === stop.id) : -1;
  const next = index >= 0 ? stops[index + 1] : undefined;

  async function generate(force = false) {
    if (!stop) return;
    if (stop.ai && !force) {
      setGuide(stop.ai);
      return;
    }
    setState('loading');
    try {
      const g = await generateStopGuide({
        stop: stop.name,
        tripName: trip.name,
        nextStop: next?.name,
        nextMode: next ? MODE_META[stop.modeToNext].label : undefined,
        month: new Intl.DateTimeFormat('en', { month: 'long' }).format(stop.arriveAt ?? trip.startDate),
      });
      setGuide(g);
      setState('idle');
      setStopExtras(trip.id, stop.id, { ai: g }).catch(() => undefined);
    } catch (err) {
      setError(err instanceof AiUnavailableError ? err.message : 'Could not get suggestions. Try again.');
      setState('error');
    }
  }

  useEffect(() => {
    setGuide(null);
    setState('idle');
    if (stop) void generate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stop?.id]);

  const mapsLink = (q: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${q}, ${stop?.name ?? ''}`)}`;

  return (
    <Sheet
      open={stop !== null}
      onClose={onClose}
      title={stop ? `${stop.name}: things to do` : ''}
      description="Suggestions by Gemini. Check opening times before you go."
      size="lg"
    >
      {state === 'loading' ? (
        <div className="space-y-3 py-2" aria-busy="true" aria-label="Getting suggestions">
          <Skeleton className="h-5 w-3/4" />
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
      ) : state === 'error' ? (
        <div className="py-6 text-center">
          <p className="text-muted">{error}</p>
          {aiEnabled ? (
            <Button variant="secondary" className="mt-4" onClick={() => generate(true)}>
              <RefreshCw className="size-4" /> Try again
            </Button>
          ) : null}
          {stop ? (
            <a href={mapsLink('things to do')} target="_blank" rel="noreferrer" className="mt-4 flex items-center justify-center gap-1.5 font-semibold text-brand">
              Search {stop.name} on Google Maps <ExternalLink className="size-4" />
            </a>
          ) : null}
        </div>
      ) : guide ? (
        <div className="space-y-5 pb-2">
          <p className="text-[17px]">{guide.summary}</p>
          {guide.bestFor ? <p className="text-sm text-muted">Good for: {guide.bestFor}</p> : null}
          <GuideList title="See" icon={<Landmark className="size-4" />} items={guide.places} link={mapsLink} />
          <GuideList title="Eat" icon={<UtensilsCrossed className="size-4" />} items={guide.food} link={mapsLink} />
          {guide.tips.length ? (
            <section>
              <h3 className="mb-2 flex items-center gap-2 text-base font-bold">
                <Lightbulb className="size-4" /> Tips
              </h3>
              <ul className="list-disc space-y-1 pl-5 text-muted">
                {guide.tips.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </section>
          ) : null}
          <div className="flex items-center justify-between border-t border-line pt-3 text-xs text-faint">
            <span className="inline-flex items-center gap-1">
              <Sparkles className="size-3.5" /> Generated {relativeTime(guide.generatedAt)}
            </span>
            <button type="button" className="inline-flex items-center gap-1 font-semibold text-brand" onClick={() => generate(true)}>
              <RefreshCw className="size-3.5" /> Refresh
            </button>
          </div>
        </div>
      ) : null}
    </Sheet>
  );
}

function GuideList({
  title,
  icon,
  items,
  link,
}: {
  title: string;
  icon: ReactNode;
  items: StopGuide['places'];
  link: (q: string) => string;
}) {
  if (!items.length) return null;
  return (
    <section>
      <h3 className="mb-2 flex items-center gap-2 text-base font-bold">
        {icon} {title}
      </h3>
      <ul className="divide-y divide-line rounded-2xl border border-line">
        {items.map((p) => (
          <li key={p.name}>
            <a href={link(p.name)} target="_blank" rel="noreferrer" className="flex items-start gap-3 px-4 py-3 hover:bg-surface-2">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{p.name}</span>
                <span className="block text-sm text-muted">{p.why}</span>
              </span>
              <ExternalLink className="mt-1 size-4 shrink-0 text-faint" aria-label="Open in Google Maps" />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
