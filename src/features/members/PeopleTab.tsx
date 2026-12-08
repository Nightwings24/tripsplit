import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Crown, DoorOpen, LogIn, MoreHorizontal, Pencil, Settings, Trash2, UserPlus, UserRoundPlus } from 'lucide-react';
import { toast } from 'sonner';
import { SUPPORTED_CURRENCIES, parseAmount, toDecimalString } from '@/domain';
import { Button } from '@/components/ui/Button';
import { Avatar, Badge, Field } from '@/components/ui/misc';
import { ConfirmSheet, Sheet } from '@/components/ui/Sheet';
import { useTrip } from '@/features/trip/TripContext';
import { renameSelf } from '@/services/auth';
import { addGuestMember, deleteTrip, removeMember, setMemberRole, setTripStatus, updateMember, updateTrip } from '@/services/tripService';
import type { TripMember } from '@/services/models';
import { cn, errorMessage, fmtDateTime, fromDateInput, fromLocalInput, toDateInput, toLocalInput, tripDay } from '@/lib/utils';

export function PeopleTab({ onInvite }: { onInvite: () => void }) {
  const { members, trip, isAdmin, actor, expenses, payments, isClosed } = useTrip();
  const [editing, setEditing] = useState<TripMember | null>(null);
  const [addGuest, setAddGuest] = useState(false);
  const [settings, setSettings] = useState(false);

  const involved = (id: string) => expenses.some((e) => e.paidBy === id || e.participants.includes(id)) || payments.some((p) => p.from === id || p.to === id);

  return (
    <section aria-labelledby="people-heading" className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="people-heading" className="text-2xl font-extrabold">
            People
          </h2>
          <p className="text-sm text-muted">
            {members.filter((m) => !m.leftAt).length} on the trip
            {members.some((m) => m.leftAt) ? `, ${members.filter((m) => m.leftAt).length} left` : ''}
          </p>
        </div>
        <div className="flex gap-2">
          {isAdmin && !isClosed ? (
            <Button variant="secondary" onClick={() => setAddGuest(true)}>
              <UserRoundPlus className="size-4" /> Add without account
            </Button>
          ) : null}
          <Button onClick={onInvite}>
            <UserPlus className="size-4" /> Invite
          </Button>
        </div>
      </div>

      <ul className="card divide-y divide-line">
        {members.map((m) => (
          <li key={m.id} className="flex items-center gap-3 px-4 py-3">
            <Avatar id={m.id} name={m.name} size={42} muted={!!m.leftAt} />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 font-semibold">
                <span className="truncate">
                  {m.name}
                  {m.id === actor.uid ? ' (you)' : ''}
                </span>
                {m.role === 'admin' ? (
                  <Badge tone="brand">
                    <Crown className="size-3" /> Admin
                  </Badge>
                ) : null}
                {m.isGuest ? <Badge>No account</Badge> : null}
                {m.leftAt ? <Badge tone="warn">Left</Badge> : null}
              </p>
              <p className="text-sm text-muted">
                Joined Day {tripDay(trip.startDate, m.joinedAt)}, {fmtDateTime(m.joinedAt)}
                {m.leftAt ? `. Left Day ${tripDay(trip.startDate, m.leftAt)}, ${fmtDateTime(m.leftAt)}` : ''}
              </p>
              {m.upiId ? <p className="text-xs text-faint">UPI: {m.upiId}</p> : null}
            </div>
            {isAdmin || m.id === actor.uid ? (
              <button
                type="button"
                onClick={() => setEditing(m)}
                className="grid size-10 place-items-center rounded-full text-muted hover:bg-surface-2"
                aria-label={`Manage ${m.name}`}
              >
                <MoreHorizontal className="size-5" />
              </button>
            ) : null}
          </li>
        ))}
      </ul>

      <div className="rounded-2xl bg-surface-2 p-4 text-sm text-muted">
        <p className="font-semibold text-text">How joining and leaving affects costs</p>
        <p className="mt-1">
          People are only charged for expenses dated while they are on the trip. Someone who joins on Day 4 does not pay for Day 1 dinner, and
          someone who leaves early does not pay for later costs. An admin can still include them in a specific expense.
        </p>
      </div>

      {isAdmin ? (
        <div className="card p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="font-semibold">Trip settings</p>
              <p className="text-sm text-muted">Name, dates, currency, budget, close or delete the trip.</p>
            </div>
            <Button variant="secondary" onClick={() => setSettings(true)}>
              <Settings className="size-4" /> Settings
            </Button>
          </div>
        </div>
      ) : null}

      <MemberSheet member={editing} onClose={() => setEditing(null)} canRemove={(id) => !involved(id)} />
      <GuestSheet open={addGuest} onClose={() => setAddGuest(false)} />
      <TripSettingsSheet open={settings} onClose={() => setSettings(false)} />
    </section>
  );
}

function MemberSheet({ member, onClose, canRemove }: { member: TripMember | null; onClose: () => void; canRemove: (id: string) => boolean }) {
  const { trip, isAdmin, actor, members } = useTrip();
  const [name, setName] = useState('');
  const [upi, setUpi] = useState('');
  const [joined, setJoined] = useState('');
  const [left, setLeft] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [lastId, setLastId] = useState<string | null>(null);

  if (member && member.id !== lastId) {
    setLastId(member.id);
    setName(member.name);
    setUpi(member.upiId ?? '');
    setJoined(toLocalInput(member.joinedAt));
    setLeft(toLocalInput(member.leftAt));
  }
  if (!member && lastId) setLastId(null);

  const self = member?.id === actor.uid;
  const lastAdmin = member?.role === 'admin' && members.filter((m) => m.role === 'admin').length === 1;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!member) return;
    const joinedAt = fromLocalInput(joined);
    const leftAt = fromLocalInput(left);
    if (!name.trim()) return toast.error('Enter a name.');
    if (upi && !/^[\w.-]{2,}@[a-zA-Z]{2,}$/.test(upi.trim())) return toast.error('That does not look like a UPI ID (name@bank).');
    if (leftAt !== null && joinedAt !== null && leftAt <= joinedAt) return toast.error('Leave time must be after the join time.');
    setBusy(true);
    try {
      const patch: Parameters<typeof updateMember>[2] = { name: name.trim(), upiId: upi.trim() || null, leftAt };
      if (isAdmin && joinedAt !== null) patch.joinedAt = joinedAt;
      await updateMember(trip.id, member.id, patch);
      if (self && name.trim() !== member.name) await renameSelf(name);
      toast.success('Saved. Balances are recalculated for everyone.');
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function role(r: 'admin' | 'member') {
    if (!member) return;
    try {
      await setMemberRole(trip.id, member.id, r);
      toast.success(r === 'admin' ? `${member.name} is now an admin.` : `${member.name} is no longer an admin.`);
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function remove() {
    if (!member) return;
    try {
      await removeMember(trip.id, member.id);
      toast.success(`${member.name} removed.`);
      setConfirmRemove(false);
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <>
      <Sheet
        open={member !== null && !confirmRemove}
        onClose={onClose}
        title={member ? (self ? 'Your details' : member.name) : ''}
        footer={
          <div className="flex gap-2 pb-1">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" form="member-form" className="flex-1" loading={busy}>
              Save
            </Button>
          </div>
        }
      >
        {member ? (
          <form id="member-form" onSubmit={save} className="space-y-4" noValidate>
            <Field label="Name" htmlFor="m-name">
              <input id="m-name" className="field" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} disabled={!self && !isAdmin} />
            </Field>
            <Field label="UPI ID" htmlFor="m-upi" hint="Lets others pay you from the settlement screen.">
              <input id="m-upi" className="field" value={upi} placeholder="name@okaxis" onChange={(e) => setUpi(e.target.value)} autoComplete="off" />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Joined" htmlFor="m-joined" hint={isAdmin ? 'Only admins can change this.' : undefined}>
                <input id="m-joined" type="datetime-local" className="field" value={joined} disabled={!isAdmin} onChange={(e) => setJoined(e.target.value)} />
              </Field>
              <Field label="Left the trip" htmlFor="m-left" hint="Not charged for anything after this.">
                <div className="flex gap-2">
                  <input id="m-left" type="datetime-local" className="field" value={left} min={joined} onChange={(e) => setLeft(e.target.value)} />
                </div>
              </Field>
            </div>
            <div className="flex flex-wrap gap-2">
              {!left ? (
                <Button size="sm" variant="secondary" onClick={() => setLeft(toLocalInput(Date.now()))}>
                  <DoorOpen className="size-4" /> {self ? 'I am leaving now' : 'Left now'}
                </Button>
              ) : (
                <Button size="sm" variant="secondary" onClick={() => setLeft('')}>
                  <LogIn className="size-4" /> Back on the trip
                </Button>
              )}
              {isAdmin && !self && !member.isGuest ? (
                member.role === 'admin' ? (
                  <Button size="sm" variant="ghost" onClick={() => role('member')}>
                    Remove admin
                  </Button>
                ) : (
                  <Button size="sm" variant="ghost" onClick={() => role('admin')}>
                    <Crown className="size-4" /> Make admin
                  </Button>
                )
              ) : null}
              {isAdmin && self && !lastAdmin ? (
                <Button size="sm" variant="ghost" onClick={() => role('member')}>
                  Step down as admin
                </Button>
              ) : null}
              {isAdmin && !self ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-owes"
                  onClick={() => (canRemove(member.id) ? setConfirmRemove(true) : toast.info(`${member.name} has expenses. Mark them as left instead so the history stays correct.`))}
                >
                  <Trash2 className="size-4" /> Remove
                </Button>
              ) : null}
            </div>
          </form>
        ) : null}
      </Sheet>
      <ConfirmSheet
        open={confirmRemove}
        title={`Remove ${member?.name}?`}
        body="They lose access to the trip. They are not part of any expense, so no balances change."
        confirmLabel="Remove"
        danger
        onConfirm={remove}
        onClose={() => setConfirmRemove(false)}
      />
    </>
  );
}

function GuestSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { trip, actor } = useTrip();
  const [name, setName] = useState('');
  const [joined, setJoined] = useState(toLocalInput(Date.now()));
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const t = fromLocalInput(joined);
    if (!name.trim() || t === null) return;
    setBusy(true);
    try {
      await addGuestMember(trip.id, actor, name, t);
      toast.success(`${name.trim()} added.`);
      setName('');
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Add someone without an account"
      description="For friends who are not using the app. You can add and split expenses for them."
      footer={
        <div className="flex gap-2 pb-1">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="guest-form" className="flex-1" loading={busy} disabled={!name.trim()}>
            Add person
          </Button>
        </div>
      }
    >
      <form id="guest-form" onSubmit={submit} className="space-y-4">
        <Field label="Name" htmlFor="g-name">
          <input id="g-name" className="field" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} autoFocus />
        </Field>
        <Field label="Joined the trip" htmlFor="g-joined" hint="Expenses before this time are not charged to them.">
          <input id="g-joined" type="datetime-local" className="field" value={joined} onChange={(e) => setJoined(e.target.value)} />
        </Field>
      </form>
    </Sheet>
  );
}

function TripSettingsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { trip, actor, isClosed, expenses } = useTrip();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', origin: '', destination: '', start: '', end: '', currency: 'INR', budget: '' });
  const [loadedFor, setLoadedFor] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<'close' | 'delete' | null>(null);

  if (open && !loadedFor) {
    setLoadedFor(true);
    setForm({
      name: trip.name,
      origin: trip.origin,
      destination: trip.destination,
      start: toDateInput(trip.startDate),
      end: toDateInput(trip.endDate),
      currency: trip.baseCurrency,
      budget: trip.budget ? toDecimalString(trip.budget, trip.baseCurrency) : '',
    });
  }
  if (!open && loadedFor) setLoadedFor(false);

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function save(e: FormEvent) {
    e.preventDefault();
    const start = fromDateInput(form.start);
    const end = fromDateInput(form.end);
    if (!form.name.trim() || !start || !end || end < start) return toast.error('Check the name and dates.');
    const budget = form.budget ? parseAmount(form.budget, form.currency) : null;
    if (form.budget && budget === null) return toast.error('Enter a valid budget.');
    setBusy(true);
    try {
      await updateTrip(trip.id, {
        name: form.name.trim(),
        origin: form.origin.trim(),
        destination: form.destination.trim(),
        startDate: start,
        endDate: end,
        baseCurrency: form.currency,
        budget,
      });
      toast.success('Trip settings saved.');
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggleClosed() {
    try {
      await setTripStatus(trip.id, actor, isClosed ? 'active' : 'closed');
      setConfirm(null);
      onClose();
      navigate(`/trip/${trip.id}/summary`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function remove() {
    try {
      await deleteTrip(trip.id, trip.joinCode);
      toast.success('Trip deleted.');
      navigate('/');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <>
      <Sheet
        open={open && confirm === null}
        onClose={onClose}
        title="Trip settings"
        footer={
          <div className="flex gap-2 pb-1">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" form="settings-form" className="flex-1" loading={busy}>
              <Pencil className="size-4" /> Save settings
            </Button>
          </div>
        }
      >
        <form id="settings-form" onSubmit={save} className="space-y-4" noValidate>
          <Field label="Trip name" htmlFor="s-name">
            <input id="s-name" className="field" value={form.name} onChange={set('name')} maxLength={80} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Start date" htmlFor="s-start">
              <input id="s-start" type="date" className="field" value={form.start} onChange={set('start')} />
            </Field>
            <Field label="End date" htmlFor="s-end">
              <input id="s-end" type="date" className="field" value={form.end} min={form.start} onChange={set('end')} />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Base currency"
              htmlFor="s-cur"
              hint={expenses.length ? 'Locked: expenses already use this currency.' : undefined}
            >
              <select id="s-cur" className="field" value={form.currency} onChange={set('currency')} disabled={expenses.length > 0}>
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
            <Field label="Group budget" htmlFor="s-budget">
              <input id="s-budget" className="field tabular" inputMode="decimal" value={form.budget} onChange={set('budget')} placeholder="Optional" />
            </Field>
          </div>
        </form>
        <div className="mt-6 space-y-3 border-t border-line pt-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="font-semibold">{isClosed ? 'Reopen the trip' : 'Close the trip'}</p>
              <p className="text-sm text-muted">
                {isClosed ? 'Allow changes to the route and expenses again.' : 'Lock changes and show the final analysis and settlement.'}
              </p>
            </div>
            <Button variant={isClosed ? 'secondary' : 'primary'} onClick={() => (isClosed ? toggleClosed() : setConfirm('close'))}>
              {isClosed ? 'Reopen' : 'Close trip'}
            </Button>
          </div>
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className={cn('font-semibold text-owes')}>Delete the trip</p>
              <p className="text-sm text-muted">Removes it for everyone.</p>
            </div>
            <Button variant="ghost" className="text-owes" onClick={() => setConfirm('delete')}>
              Delete
            </Button>
          </div>
        </div>
      </Sheet>
      <ConfirmSheet
        open={confirm === 'close'}
        title="Close the trip?"
        body="Everyone sees the final analysis and who pays whom. The route and expenses become read-only. You can reopen it later."
        confirmLabel="Close and settle"
        onConfirm={toggleClosed}
        onClose={() => setConfirm(null)}
      />
      <ConfirmSheet
        open={confirm === 'delete'}
        title="Delete this trip for everyone?"
        body="This cannot be undone. Export the expenses first if you need a record."
        confirmLabel="Delete trip"
        danger
        onConfirm={remove}
        onClose={() => setConfirm(null)}
      />
    </>
  );
}
