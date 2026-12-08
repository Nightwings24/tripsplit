import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Clock,
  GripVertical,
  List,
  Map as MapIcon,
  MapPinned,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { buildLegs, formatDuration, orderKeyAt, orderKeyForMove, stayMinutes, validateRoute, type Leg, type TravelMode } from '@/domain';
import { Button } from '@/components/ui/Button';
import { Badge, EmptyState, Money, Segmented, Skeleton } from '@/components/ui/misc';
import { ConfirmSheet } from '@/components/ui/Sheet';
import { MODE_META } from '@/components/ui/meta';
import { useTrip } from '@/features/trip/TripContext';
import { deleteStop, patchStop } from '@/services/tripService';
import type { TripStop } from '@/services/models';
import { cn, errorMessage, fmtDateTime, tripDay } from '@/lib/utils';
import { ModePicker, StopSheet, type StopSheetState } from './StopSheet';
import { StopGuideSheet } from './StopGuideSheet';

const RouteMap = lazy(() => import('./RouteMap'));

export function RouteTab() {
  const { trip, stops, actor, isClosed, expenses, currency } = useTrip();
  const [view, setView] = useState<'timeline' | 'map'>('timeline');
  const [sheet, setSheet] = useState<StopSheetState>(null);
  const [guideFor, setGuideFor] = useState<TripStop | null>(null);
  const [toDelete, setToDelete] = useState<TripStop | null>(null);

  const legs = useMemo(() => buildLegs(stops), [stops]);
  const issues = useMemo(() => validateRoute(stops, trip), [stops, trip]);
  const spendByStop = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of expenses) if (e.stopId) m.set(e.stopId, (m.get(e.stopId) ?? 0) + e.amount);
    return m;
  }, [expenses]);
  const totalKm = legs.reduce((s, l) => s + (l.distanceKm ?? 0), 0);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  async function move(from: number, to: number) {
    if (to < 0 || to >= stops.length || from === to) return;
    const stop = stops[from];
    try {
      await patchStop(trip.id, stop.id, actor, { order: orderKeyForMove(stops, from, to) });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  function onDragEnd(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return;
    const from = stops.findIndex((s) => s.id === e.active.id);
    const to = stops.findIndex((s) => s.id === e.over!.id);
    void move(from, to);
  }

  function insertAt(index: number) {
    const before = stops[index - 1];
    const after = stops[index];
    setSheet({
      mode: 'new',
      order: orderKeyAt(stops, index),
      positionLabel:
        before && after
          ? `Between ${before.name} and ${after.name}`
          : before
            ? `After ${before.name}, at the end of the route`
            : after
              ? `Before ${after.name}, at the start of the route`
              : 'First stop of the route',
      defaultMode: before?.modeToNext ?? 'car',
      arriveAt: before?.departAt ?? null,
    });
  }

  async function setMode(stop: TripStop, mode: TravelMode) {
    try {
      await patchStop(trip.id, stop.id, actor, { modeToNext: mode });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function confirmDelete() {
    if (!toDelete) return;
    try {
      await deleteStop(trip.id, toDelete.id, actor, toDelete.name);
      toast.success(`${toDelete.name} removed from the route.`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
    setToDelete(null);
  }

  const issueFor = (id: string) =>
    issues.filter((i) => ('stopId' in i ? i.stopId === id : i.fromId === id));

  return (
    <section aria-labelledby="route-heading">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="route-heading" className="text-2xl font-extrabold">
            Route
          </h2>
          <p className="text-sm text-muted">
            {stops.length} stops, {legs.length} {legs.length === 1 ? 'journey' : 'journeys'}
            {totalKm > 0 ? `, about ${totalKm.toLocaleString('en-IN')} km` : ''}
          </p>
        </div>
        <Segmented
          label="Route view"
          value={view}
          onChange={setView}
          options={[
            { value: 'timeline', label: <span className="inline-flex items-center gap-1.5"><List className="size-4" /> Timeline</span> },
            { value: 'map', label: <span className="inline-flex items-center gap-1.5"><MapIcon className="size-4" /> Map</span> },
          ]}
        />
      </div>

      {view === 'map' ? (
        <Suspense fallback={<Skeleton className="h-[60vh]" />}>
          <RouteMap />
        </Suspense>
      ) : stops.length === 0 ? (
        <EmptyState
          className="card"
          icon={<MapPinned className="size-6" />}
          title="No stops yet"
          body="Add where the trip starts. Then add the places you will stop at and how you will travel between them."
          action={
            !isClosed ? (
              <Button onClick={() => insertAt(0)}>
                <Plus className="size-4" /> Add first stop
              </Button>
            ) : undefined
          }
        />
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={stops.map((s) => s.id)} strategy={verticalListSortingStrategy}>
            <ol className="relative">
              {!isClosed ? (
                <li>
                  <InsertButton onClick={() => insertAt(0)} label={`Add a stop before ${stops[0].name}`} first />
                </li>
              ) : null}
              {stops.map((stop, i) => (
                <SortableStop
                  key={stop.id}
                  stop={stop}
                  index={i}
                  count={stops.length}
                  leg={legs[i]}
                  tripStart={trip.startDate}
                  spend={spendByStop.get(stop.id) ?? 0}
                  currency={currency}
                  readOnly={isClosed}
                  issues={issueFor(stop.id).map((x) => x.kind)}
                  onEdit={() => setSheet({ mode: 'edit', stop, isLast: i === stops.length - 1 })}
                  onDelete={() => setToDelete(stop)}
                  onMove={(dir) => move(i, i + dir)}
                  onInsertAfter={() => insertAt(i + 1)}
                  onMode={(m) => setMode(stop, m)}
                  onGuide={() => setGuideFor(stop)}
                />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
      )}

      <StopSheet state={sheet} onClose={() => setSheet(null)} />
      <StopGuideSheet stop={guideFor} onClose={() => setGuideFor(null)} />
      <ConfirmSheet
        open={toDelete !== null}
        title={`Remove ${toDelete?.name ?? 'stop'}?`}
        body="The stop is removed for everyone. Expenses linked to it stay in the trip."
        confirmLabel="Remove stop"
        danger
        onConfirm={confirmDelete}
        onClose={() => setToDelete(null)}
      />
    </section>
  );
}

interface StopProps {
  stop: TripStop;
  index: number;
  count: number;
  leg: Leg | undefined;
  tripStart: number;
  spend: number;
  currency: string;
  readOnly: boolean;
  issues: string[];
  onEdit: () => void;
  onDelete: () => void;
  onMove: (dir: -1 | 1) => void;
  onInsertAfter: () => void;
  onMode: (m: TravelMode) => void;
  onGuide: () => void;
}

function SortableStop(props: StopProps) {
  const { stop, index, count, leg, tripStart, spend, currency, readOnly, issues } = props;
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: stop.id,
    disabled: readOnly,
  });
  const first = index === 0;
  const last = index === count - 1;
  const stay = stayMinutes(stop);
  const [pickMode, setPickMode] = useState(false);
  const meta = leg ? MODE_META[leg.mode] : null;

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn('relative', isDragging && 'z-10 opacity-90')}
    >
      <div className="flex gap-3">
        {/* Transit line rail */}
        <div className="relative flex w-6 shrink-0 justify-center" aria-hidden>
          <span
            className={cn(
              'relative z-[1] mt-5 size-5 rounded-full border-[4px] bg-surface',
              first || last ? 'border-text' : 'border-muted',
            )}
          />
          {meta ? (
            <span
              className="absolute top-10 -bottom-5 w-[5px] rounded-full"
              style={{
                background: meta.dashed ? `repeating-linear-gradient(180deg, ${meta.color} 0 7px, transparent 7px 12px)` : meta.color,
              }}
            />
          ) : null}
        </div>

        <article className={cn('card mb-3 min-w-0 flex-1 p-4', isDragging && 'shadow-[var(--shadow-lift)]')} aria-label={`Stop ${index + 1}: ${stop.name}`}>
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-faint">
                {first ? 'Start' : last ? 'End' : `Stop ${index}`}
                {stop.arriveAt ? `, Day ${tripDay(tripStart, stop.arriveAt)}` : stop.departAt ? `, Day ${tripDay(tripStart, stop.departAt)}` : ''}
              </p>
              <h3 className="truncate text-xl font-bold">{stop.name}</h3>
            </div>
            {!readOnly ? (
              <div className="-mr-2 flex items-center">
                <button
                  ref={setActivatorNodeRef}
                  type="button"
                  className="hidden size-9 cursor-grab touch-none place-items-center rounded-full text-faint hover:bg-surface-2 sm:grid"
                  aria-label={`Drag to reorder ${stop.name}`}
                  {...attributes}
                  {...listeners}
                >
                  <GripVertical className="size-4" />
                </button>
                <IconBtn label={`Move ${stop.name} up`} disabled={first} onClick={() => props.onMove(-1)}>
                  <ArrowUp className="size-4" />
                </IconBtn>
                <IconBtn label={`Move ${stop.name} down`} disabled={last} onClick={() => props.onMove(1)}>
                  <ArrowDown className="size-4" />
                </IconBtn>
                <IconBtn label={`Edit ${stop.name}`} onClick={props.onEdit}>
                  <Pencil className="size-4" />
                </IconBtn>
                <IconBtn label={`Remove ${stop.name}`} onClick={props.onDelete}>
                  <Trash2 className="size-4" />
                </IconBtn>
              </div>
            ) : null}
          </div>

          <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
            {stop.arriveAt ? (
              <div className="flex gap-1.5">
                <dt className="text-muted">Arrive</dt>
                <dd className="font-medium">{fmtDateTime(stop.arriveAt)}</dd>
              </div>
            ) : null}
            {stop.departAt ? (
              <div className="flex gap-1.5">
                <dt className="text-muted">Leave</dt>
                <dd className="font-medium">{fmtDateTime(stop.departAt)}</dd>
              </div>
            ) : null}
            {stay !== null && stay > 0 ? (
              <div className="flex items-center gap-1.5">
                <dt className="sr-only">Stay</dt>
                <dd className="inline-flex items-center gap-1 font-medium text-muted">
                  <Clock className="size-3.5" aria-hidden /> {formatDuration(stay)} stay
                </dd>
              </div>
            ) : null}
            {spend > 0 ? (
              <div className="flex gap-1.5">
                <dt className="text-muted">Spent here</dt>
                <dd className="font-medium">
                  <Money amount={spend} currency={currency} />
                </dd>
              </div>
            ) : null}
          </dl>
          {stop.notes ? <p className="mt-2 text-sm whitespace-pre-line text-muted">{stop.notes}</p> : null}
          {issues.length > 0 ? (
            <p className="mt-2 flex items-center gap-1.5 text-sm text-warn">
              <AlertTriangle className="size-4 shrink-0" aria-hidden />
              {issues.includes('depart-before-arrive')
                ? 'Leaves before it arrives. Check the times.'
                : issues.includes('overlap')
                  ? 'Next stop’s arrival is before leaving here.'
                  : 'Dates fall outside the trip dates.'}
            </p>
          ) : null}
          <button
            type="button"
            onClick={props.onGuide}
            className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-3 py-1.5 text-sm font-semibold text-brand hover:brightness-95"
          >
            <Sparkles className="size-4" aria-hidden />
            {stop.ai ? 'See things to do' : 'Things to do and eat'}
          </button>
        </article>
      </div>

      {leg && meta ? (
        <div className="relative mb-3 flex gap-3">
          <div className="w-6 shrink-0" aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={readOnly}
                onClick={() => setPickMode((p) => !p)}
                aria-expanded={pickMode}
                aria-label={`Travel from ${leg.from.name} to ${leg.to.name} by ${meta.label}. Change mode`}
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:cursor-default"
                style={{ background: meta.color }}
              >
                <meta.icon className="size-4" aria-hidden /> {meta.label}
              </button>
              <span className="text-sm text-muted">
                to {leg.to.name}
                {leg.plannedMinutes !== null && leg.plannedMinutes > 0
                  ? `, ${formatDuration(leg.plannedMinutes)} planned`
                  : leg.estimatedMinutes !== null
                    ? `, about ${formatDuration(leg.estimatedMinutes)}`
                    : ''}
                {leg.distanceKm ? `, ${leg.distanceKm.toLocaleString('en-IN')} km` : ''}
              </span>
              {leg.plannedMinutes !== null && leg.estimatedMinutes !== null && leg.plannedMinutes > 0 && leg.plannedMinutes < leg.estimatedMinutes * 0.6 ? (
                <Badge tone="warn">Tight: usually {formatDuration(leg.estimatedMinutes)}</Badge>
              ) : null}
              {!readOnly ? (
                <button
                  type="button"
                  onClick={props.onInsertAfter}
                  className="ml-auto inline-flex items-center gap-1 rounded-full border border-dashed border-line px-3 py-1 text-sm font-medium text-muted hover:border-faint hover:text-text"
                >
                  <Plus className="size-3.5" aria-hidden /> Stop here
                </button>
              ) : null}
            </div>
            {pickMode && !readOnly ? (
              <div className="mt-2 max-w-md animate-fade-in">
                <ModePicker
                  value={leg.mode}
                  onChange={(m) => {
                    props.onMode(m);
                    setPickMode(false);
                  }}
                />
              </div>
            ) : null}
          </div>
        </div>
      ) : last && !readOnly ? (
        <InsertButton onClick={props.onInsertAfter} label="Add a stop at the end" />
      ) : null}
    </li>
  );
}

function InsertButton({ onClick, label, first }: { onClick: () => void; label: string; first?: boolean }) {
  return (
    <div className={cn('flex gap-3', first ? 'mb-2' : 'mt-1')}>
      <div className="w-6 shrink-0" aria-hidden />
      <button
        type="button"
        onClick={onClick}
        className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-line px-3 py-1.5 text-sm font-medium text-muted hover:border-faint hover:text-text"
      >
        <Plus className="size-4" aria-hidden /> {label}
      </button>
    </div>
  );
}

function IconBtn({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="grid size-9 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-text disabled:opacity-30"
    >
      {children}
    </button>
  );
}
