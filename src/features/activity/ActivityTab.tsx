import { History } from 'lucide-react';
import { Avatar, EmptyState } from '@/components/ui/misc';
import { useTrip } from '@/features/trip/TripContext';
import { fmtDateTime, relativeTime } from '@/lib/utils';

export function ActivityTab() {
  const { activity, actor } = useTrip();
  return (
    <section aria-labelledby="act-heading">
      <h2 id="act-heading" className="mb-1 text-2xl font-extrabold">
        Activity
      </h2>
      <p className="mb-4 text-sm text-muted">Every change by anyone in the group, newest first.</p>
      {activity.length === 0 ? (
        <EmptyState className="card" icon={<History className="size-6" />} title="Nothing yet" body="Changes to the route, people and expenses show up here." />
      ) : (
        <ol className="card divide-y divide-line">
          {activity.map((a) => (
            <li key={a.id} className="flex items-start gap-3 px-4 py-3">
              <Avatar id={a.actorId} name={a.actorName} size={32} />
              <p className="min-w-0 flex-1 text-[15px]">
                <span className="font-semibold">{a.actorId === actor.uid ? 'You' : a.actorName}</span> {a.text}
                <time dateTime={new Date(a.ts).toISOString()} title={fmtDateTime(a.ts)} className="block text-xs text-faint">
                  {relativeTime(a.ts)}
                </time>
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
