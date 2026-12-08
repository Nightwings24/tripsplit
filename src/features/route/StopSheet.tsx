import { useEffect, useState, type FormEvent } from 'react';
import { MapPin } from 'lucide-react';
import { toast } from 'sonner';
import { TRAVEL_MODES, type TravelMode } from '@/domain';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/misc';
import { Sheet } from '@/components/ui/Sheet';
import { MODE_META } from '@/components/ui/meta';
import { useTrip } from '@/features/trip/TripContext';
import { searchPlaces, type Place } from '@/services/external';
import { addStop, ConflictError, saveStop } from '@/services/tripService';
import type { TripStop } from '@/services/models';
import { cn, errorMessage, fromLocalInput, toLocalInput } from '@/lib/utils';

export type StopSheetState =
  | { mode: 'new'; order: string; positionLabel: string; defaultMode?: TravelMode; arriveAt?: number | null }
  | { mode: 'edit'; stop: TripStop; isLast: boolean }
  | null;

export function StopSheet({ state, onClose }: { state: StopSheetState; onClose: () => void }) {
  const { trip, actor, stops } = useTrip();
  const editing = state?.mode === 'edit' ? state.stop : null;
  const [name, setName] = useState('');
  const [arrive, setArrive] = useState('');
  const [depart, setDepart] = useState('');
  const [notes, setNotes] = useState('');
  const [mode, setMode] = useState<TravelMode>('car');
  const [place, setPlace] = useState<Place | null>(null);
  const [suggestions, setSuggestions] = useState<Place[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!state) return;
    setError(null);
    setSuggestions([]);
    if (state.mode === 'edit') {
      const s = state.stop;
      setName(s.name);
      setArrive(toLocalInput(s.arriveAt));
      setDepart(toLocalInput(s.departAt));
      setNotes(s.notes ?? '');
      setMode(s.modeToNext);
      setPlace(s.lat != null && s.lng != null ? { name: s.name, label: s.name, lat: s.lat, lng: s.lng } : null);
    } else {
      setName('');
      setArrive(toLocalInput(state.arriveAt ?? null));
      setDepart('');
      setNotes('');
      setMode(state.defaultMode ?? 'car');
      setPlace(null);
    }
  }, [state]);

  // Debounced place search; the app works fine if it fails.
  useEffect(() => {
    if (!state || name.trim().length < 3 || place?.name === name) {
      setSuggestions([]);
      return;
    }
    const t = setTimeout(() => {
      searchPlaces(name).then(setSuggestions);
    }, 450);
    return () => clearTimeout(t);
  }, [name, place, state]);

  // Keep a live copy: if someone else edits this stop while the sheet is open, warn.
  const live = editing ? stops.find((s) => s.id === editing.id) : null;
  const changedElsewhere = editing && live && live.version !== editing.version && live.updatedBy !== actor.uid;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!state) return;
    if (!name.trim()) {
      setError('Name the stop.');
      return;
    }
    const arriveAt = fromLocalInput(arrive);
    const departAt = fromLocalInput(depart);
    if (arriveAt && departAt && departAt < arriveAt) {
      setError('Departure is before arrival.');
      return;
    }
    setBusy(true);
    const input = {
      name,
      arriveAt,
      departAt,
      notes,
      modeToNext: mode,
      lat: place?.lat ?? (editing && editing.name === name ? editing.lat : null),
      lng: place?.lng ?? (editing && editing.name === name ? editing.lng : null),
    };
    try {
      if (state.mode === 'new') {
        await addStop(trip.id, actor, { ...input, order: state.order });
        toast.success(`${name.trim()} added to the route.`);
      } else {
        await saveStop(trip.id, state.stop.id, actor, state.stop.version, input);
        toast.success('Stop saved.');
      }
      onClose();
    } catch (err) {
      if (err instanceof ConflictError) {
        setError('Someone else saved this stop a moment ago. Close and reopen it to see their version, then edit again.');
      } else {
        setError(errorMessage(err));
      }
    } finally {
      setBusy(false);
    }
  }

  const isLast = state?.mode === 'edit' ? state.isLast : false;

  return (
    <Sheet
      open={state !== null}
      onClose={onClose}
      title={state?.mode === 'edit' ? `Edit ${state.stop.name}` : 'Add a stop'}
      description={state?.mode === 'new' ? state.positionLabel : undefined}
      footer={
        <div className="flex gap-2 pb-1">
          <Button variant="ghost" onClick={onClose} className="flex-1 sm:flex-none">
            Cancel
          </Button>
          <Button type="submit" form="stop-form" loading={busy} className="flex-1">
            {state?.mode === 'edit' ? 'Save stop' : 'Add stop'}
          </Button>
        </div>
      }
    >
      <form id="stop-form" onSubmit={submit} className="space-y-4 pt-1" noValidate>
        {changedElsewhere ? (
          <p role="status" className="rounded-xl bg-warn-soft px-3 py-2 text-sm text-warn">
            Someone just changed this stop. Saving now will be blocked so their change is not lost.
          </p>
        ) : null}
        <Field label="Place" htmlFor="stop-name">
          <div className="relative">
            <input
              id="stop-name"
              className="field"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setPlace(null);
              }}
              placeholder="Ajmer"
              autoComplete="off"
              maxLength={120}
              autoFocus
              role="combobox"
              aria-expanded={suggestions.length > 0}
              aria-controls="stop-suggestions"
            />
            {suggestions.length > 0 ? (
              <ul id="stop-suggestions" role="listbox" className="card absolute inset-x-0 top-full z-10 mt-1 max-h-60 overflow-auto p-1 shadow-[var(--shadow-lift)]">
                {suggestions.map((s) => (
                  <li key={`${s.lat},${s.lng}`} role="option" aria-selected={false}>
                    <button
                      type="button"
                      className="flex w-full items-start gap-2 rounded-lg px-3 py-2 text-left hover:bg-surface-2"
                      onClick={() => {
                        setPlace(s);
                        setName(s.name);
                        setSuggestions([]);
                      }}
                    >
                      <MapPin className="mt-0.5 size-4 shrink-0 text-faint" aria-hidden />
                      <span className="min-w-0">
                        <span className="block font-medium">{s.name}</span>
                        <span className="block truncate text-xs text-muted">{s.label}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          {place ? <p className="mt-1 text-xs text-owed">Located on the map.</p> : null}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Arrive" htmlFor="stop-arrive">
            <input id="stop-arrive" type="datetime-local" className="field" value={arrive} onChange={(e) => setArrive(e.target.value)} />
          </Field>
          <Field label="Leave" htmlFor="stop-depart">
            <input id="stop-depart" type="datetime-local" className="field" value={depart} min={arrive || undefined} onChange={(e) => setDepart(e.target.value)} />
          </Field>
        </div>
        {!isLast ? (
          <fieldset>
            <legend className="label">Travel to the next stop by</legend>
            <ModePicker value={mode} onChange={setMode} />
          </fieldset>
        ) : null}
        <Field label="Notes" htmlFor="stop-notes">
          <textarea
            id="stop-notes"
            className="field min-h-20"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Hotel name, PNR, check-in time…"
            maxLength={1000}
          />
        </Field>
        {error ? (
          <p role="alert" className="text-sm text-owes">
            {error}
          </p>
        ) : null}
      </form>
    </Sheet>
  );
}

export function ModePicker({ value, onChange, compact }: { value: TravelMode; onChange: (m: TravelMode) => void; compact?: boolean }) {
  return (
    <div role="radiogroup" aria-label="Mode of travel" className={cn('grid gap-2', compact ? 'grid-cols-6' : 'grid-cols-3 sm:grid-cols-6')}>
      {TRAVEL_MODES.map((m) => {
        const meta = MODE_META[m];
        const selected = m === value;
        return (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={meta.label}
            title={meta.label}
            onClick={() => onChange(m)}
            className={cn(
              'flex flex-col items-center gap-1 rounded-xl border px-1 py-2 text-xs font-semibold transition',
              selected ? 'border-transparent text-white' : 'border-line text-muted hover:bg-surface-2',
            )}
            style={selected ? { background: meta.color } : undefined}
          >
            <meta.icon className="size-5" aria-hidden />
            {compact ? null : meta.label.split(' /')[0]}
          </button>
        );
      })}
    </div>
  );
}
