import { useMemo, useState } from 'react';
import { CalendarClock, Download, MessageCircle, Pencil, Plus, Receipt, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { CATEGORIES, computeShares, formatMoney, type Category } from '@/domain';
import { Button } from '@/components/ui/Button';
import { Avatar, Badge, Chip, EmptyState, Money } from '@/components/ui/misc';
import { CATEGORY_META } from '@/components/ui/meta';
import { useTrip } from '@/features/trip/TripContext';
import { addComment, deleteExpense, restoreExpense } from '@/services/tripService';
import type { TripExpense } from '@/services/models';
import { cn, errorMessage, fmtDateTime, fmtWeekday, relativeTime, startOfDay, tripDay } from '@/lib/utils';
import { downloadExpensesCsv } from '@/features/summary/exports';

export function ExpensesTab({ onAdd, onEdit }: { onAdd: () => void; onEdit: (e: TripExpense) => void }) {
  const { expenses, currency, trip, isClosed, members, stops } = useTrip();
  const [filter, setFilter] = useState<Category | 'all' | 'fixed'>('all');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return expenses.filter(
      (e) =>
        (filter === 'all' || (filter === 'fixed' ? e.isFixed : e.category === filter)) &&
        (!q || e.title.toLowerCase().includes(q) || (e.notes ?? '').toLowerCase().includes(q)),
    );
  }, [expenses, filter, query]);

  const groups = useMemo(() => {
    const map = new Map<number, TripExpense[]>();
    for (const e of filtered) {
      const k = startOfDay(e.date);
      map.set(k, [...(map.get(k) ?? []), e]);
    }
    return [...map.entries()].sort(([a], [b]) => b - a);
  }, [filtered]);

  const total = expenses.reduce((s, e) => s + e.amount, 0);
  const filteredTotal = filtered.reduce((s, e) => s + e.amount, 0);
  const budget = trip.budget;

  return (
    <section aria-labelledby="exp-heading">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="exp-heading" className="text-2xl font-extrabold">
            Expenses
          </h2>
          <p className="text-sm text-muted">
            {expenses.length} {expenses.length === 1 ? 'expense' : 'expenses'}, <Money amount={total} currency={currency} /> in total
          </p>
        </div>
        {expenses.length > 0 ? (
          <Button variant="secondary" size="sm" onClick={() => downloadExpensesCsv(trip, members, expenses, stops)}>
            <Download className="size-4" /> CSV
          </Button>
        ) : null}
      </div>

      {budget ? <BudgetBar spent={total} budget={budget} currency={currency} /> : null}

      {expenses.length === 0 ? (
        <EmptyState
          className="card"
          icon={<Receipt className="size-6" />}
          title="No expenses yet"
          body="Add costs as they happen, or enter pre-booked costs like hotels and tickets now. Each one is split only among the people it is for."
          action={
            !isClosed ? (
              <Button onClick={onAdd}>
                <Plus className="size-4" /> Add the first expense
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="mb-4 space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" aria-hidden />
              <input
                type="search"
                aria-label="Search expenses"
                className="field pl-9"
                placeholder="Search expenses"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="toolbar" aria-label="Filter by category">
              <Chip selected={filter === 'all'} onClick={() => setFilter('all')}>
                All
              </Chip>
              <Chip selected={filter === 'fixed'} onClick={() => setFilter('fixed')}>
                <CalendarClock className="size-4" aria-hidden /> Pre-booked
              </Chip>
              {CATEGORIES.filter((c) => expenses.some((e) => e.category === c)).map((c) => {
                const m = CATEGORY_META[c];
                return (
                  <Chip key={c} selected={filter === c} onClick={() => setFilter(c)}>
                    <m.icon className="size-4" aria-hidden /> {m.label}
                  </Chip>
                );
              })}
            </div>
            {filter !== 'all' || query ? (
              <p className="text-sm text-muted" aria-live="polite">
                {filtered.length} shown, <Money amount={filteredTotal} currency={currency} />
              </p>
            ) : null}
          </div>

          {groups.length === 0 ? (
            <p className="card p-6 text-center text-muted">No expenses match. Clear the search or pick another category.</p>
          ) : (
            <div className="space-y-6">
              {groups.map(([day, list]) => (
                <section key={day} aria-label={fmtWeekday(day)}>
                  <h3 className="mb-2 flex items-baseline justify-between px-1 text-sm font-semibold text-muted">
                    <span>
                      Day {tripDay(trip.startDate, day)}, {fmtWeekday(day)}
                    </span>
                    <Money amount={list.reduce((s, e) => s + e.amount, 0)} currency={currency} />
                  </h3>
                  <ul className="card divide-y divide-line overflow-hidden">
                    {list.map((e) => (
                      <ExpenseRow key={e.id} expense={e} open={open === e.id} onToggle={() => setOpen(open === e.id ? null : e.id)} onEdit={() => onEdit(e)} />
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

function BudgetBar({ spent, budget, currency }: { spent: number; budget: number; currency: string }) {
  const pct = Math.min(100, Math.round((spent / budget) * 100));
  const over = spent > budget;
  return (
    <div className="card mb-4 p-4">
      <div className="flex items-baseline justify-between text-sm">
        <span className="font-semibold">Group budget</span>
        <span className={cn('tabular', over ? 'font-semibold text-owes' : 'text-muted')}>
          {formatMoney(spent, currency)} of {formatMoney(budget, currency)}
          {over ? `, ${formatMoney(spent - budget, currency)} over` : ''}
        </span>
      </div>
      <div
        className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Budget used"
      >
        <div className={cn('h-full rounded-full', over ? 'bg-owes' : pct > 85 ? 'bg-accent' : 'bg-owed')} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function ExpenseRow({ expense: e, open, onToggle, onEdit }: { expense: TripExpense; open: boolean; onToggle: () => void; onEdit: () => void }) {
  const { members, currency, nameOf, actor, trip, isAdmin, isClosed, comments, stops } = useTrip();
  const meta = CATEGORY_META[e.category];
  const { shares, resolution } = useMemo(() => computeShares(e, members), [e, members]);
  const myShare = shares.get(actor.uid) ?? 0;
  const myDelta = (e.paidBy === actor.uid ? e.amount : 0) - myShare;
  const thread = comments.filter((c) => c.targetId === e.id);
  const stop = stops.find((s) => s.id === e.stopId);
  const [comment, setComment] = useState('');
  const canDelete = !isClosed && (isAdmin || e.createdBy === actor.uid);

  async function remove() {
    try {
      await deleteExpense(trip.id, actor, e);
      toast(`Deleted “${e.title}”.`, {
        action: { label: 'Undo', onClick: () => restoreExpense(trip.id, actor, e).catch((err) => toast.error(errorMessage(err))) },
      });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function sendComment() {
    if (!comment.trim()) return;
    try {
      await addComment(trip.id, actor, e.id, comment);
      setComment('');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <li>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2/60">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl" style={{ background: `${meta.color}1f`, color: meta.color }}>
          <meta.icon className="size-5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate font-semibold">{e.title}</span>
            {e.isFixed ? <Badge>Pre-booked</Badge> : null}
            {thread.length ? (
              <span className="inline-flex items-center gap-0.5 text-xs text-faint">
                <MessageCircle className="size-3.5" aria-hidden /> {thread.length}
              </span>
            ) : null}
          </span>
          <span className="block truncate text-sm text-muted">
            {nameOf(e.paidBy)} paid, split {shares.size} {shares.size === 1 ? 'way' : 'ways'}
            {resolution.excluded.some((x) => x.reason !== 'unknown-member') ? ', some not charged' : ''}
          </span>
        </span>
        <span className="text-right">
          <span className="block font-semibold tabular">{formatMoney(e.amount, currency)}</span>
          {myDelta !== 0 ? (
            <span className={cn('block text-xs font-medium tabular', myDelta > 0 ? 'text-owed' : 'text-owes')}>
              {myDelta > 0 ? 'you lent ' : 'you owe '}
              {formatMoney(Math.abs(myDelta), currency)}
            </span>
          ) : (
            <span className="block text-xs text-faint">not involved</span>
          )}
        </span>
      </button>
      {open ? (
        <div className="animate-fade-in space-y-4 border-t border-line bg-surface-2/40 px-4 py-4">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
            <div>
              <dt className="text-muted">When</dt>
              <dd className="font-medium">{fmtDateTime(e.date)}</dd>
            </div>
            <div>
              <dt className="text-muted">Split</dt>
              <dd className="font-medium capitalize">{e.splitType === 'percent' ? 'Percent' : e.splitType}</dd>
            </div>
            {stop ? (
              <div>
                <dt className="text-muted">Stop</dt>
                <dd className="font-medium">{stop.name}</dd>
              </div>
            ) : null}
            {e.original ? (
              <div>
                <dt className="text-muted">Paid in</dt>
                <dd className="font-medium">
                  {formatMoney(e.original.amount, e.original.currency)} at {e.original.rate}
                </dd>
              </div>
            ) : null}
          </dl>
          <ul className="space-y-1.5" aria-label="Shares">
            {[...shares].map(([id, share]) => (
              <li key={id} className="flex items-center gap-2 text-sm">
                <Avatar id={id} name={members.find((m) => m.id === id)?.name ?? '?'} size={24} />
                <span className="flex-1">{nameOf(id)}</span>
                <span className="tabular">{formatMoney(share, currency)}</span>
              </li>
            ))}
            {resolution.excluded
              .filter((x) => x.reason !== 'unknown-member')
              .map((x) => (
                <li key={x.id} className="flex items-center gap-2 text-sm text-faint">
                  <Avatar id={x.id} name={members.find((m) => m.id === x.id)?.name ?? '?'} size={24} muted />
                  <span className="flex-1">{nameOf(x.id)}</span>
                  <span>{x.reason === 'not-joined-yet' ? 'not charged: joined later' : 'not charged: had left'}</span>
                </li>
              ))}
          </ul>
          {e.notes ? <p className="text-sm text-muted">{e.notes}</p> : null}

          <div className="space-y-2">
            {thread.map((c) => (
              <p key={c.id} className="text-sm">
                <span className="font-semibold">{c.authorId === actor.uid ? 'You' : c.authorName}</span>{' '}
                <span className="text-muted">{c.text}</span> <span className="text-xs text-faint">{relativeTime(c.ts)}</span>
              </p>
            ))}
            <form
              className="flex gap-2"
              onSubmit={(ev) => {
                ev.preventDefault();
                void sendComment();
              }}
            >
              <input
                aria-label={`Comment on ${e.title}`}
                className="field h-9 py-1 text-sm"
                placeholder="Add a comment"
                value={comment}
                maxLength={500}
                onChange={(ev) => setComment(ev.target.value)}
              />
              <Button type="submit" size="sm" variant="secondary" disabled={!comment.trim()}>
                Send
              </Button>
            </form>
          </div>

          {!isClosed ? (
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={onEdit}>
                <Pencil className="size-4" /> Edit
              </Button>
              {canDelete ? (
                <Button size="sm" variant="ghost" className="text-owes" onClick={remove}>
                  <Trash2 className="size-4" /> Delete
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
