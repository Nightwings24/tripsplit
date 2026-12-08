import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, BarChart3, History, Lock, Map as MapIcon, Plus, Receipt, Scale, Share2, Users, WifiOff } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { useOnline, useTripData } from '@/hooks/useTripData';
import { TripProvider, useTrip } from '@/features/trip/TripContext';
import { heartbeat } from '@/services/tripService';
import { Avatar, Badge, EmptyState, Skeleton } from '@/components/ui/misc';
import { RouteLine } from '@/components/RouteLine';
import { AccountMenu, Logo, ThemeToggle } from '@/components/AppHeader';
import { SignInSheet } from '@/features/auth/SignInSheet';
import { cn, fmtRange } from '@/lib/utils';
import { RouteTab } from '@/features/route/RouteTab';
import { ExpensesTab } from '@/features/expenses/ExpensesTab';
import { BalancesTab } from '@/features/balances/BalancesTab';
import { PeopleTab } from '@/features/members/PeopleTab';
import { ActivityTab } from '@/features/activity/ActivityTab';
import { ExpenseSheet, type ExpenseSheetState } from '@/features/expenses/ExpenseSheet';
import { InviteSheet } from '@/features/members/InviteSheet';

// Charts are the heaviest part of the app: load them only when needed.
const SummaryTab = lazy(() => import('@/features/summary/SummaryTab'));

const TABS = [
  { to: 'route', label: 'Route', icon: MapIcon },
  { to: 'expenses', label: 'Expenses', icon: Receipt },
  { to: 'balances', label: 'Balances', icon: Scale },
  { to: 'people', label: 'People', icon: Users },
  { to: 'summary', label: 'Summary', icon: BarChart3 },
] as const;

export function TripPage() {
  const { tripId } = useParams();
  const { actor, loading: authLoading } = useAuth();
  const data = useTripData(tripId, actor?.uid);
  const navigate = useNavigate();

  if (!authLoading && !actor) {
    return (
      <SignInSheet
        open
        onClose={() => navigate('/')}
        reason="Sign in to open this trip. If you were invited, use the invite link."
      />
    );
  }

  if (data.error) {
    return (
      <div className="mx-auto max-w-md px-5 pt-16">
        <EmptyState
          className="card"
          icon={<Lock className="size-6" />}
          title="Cannot open this trip"
          body={data.error}
          action={
            <Link to="/" className="font-semibold text-brand">
              Go to your trips
            </Link>
          }
        />
      </div>
    );
  }

  if (data.loading || !data.trip || !actor) return <TripSkeleton />;

  return (
    <TripProvider data={{ ...data, trip: data.trip }} actor={actor}>
      <TripShell />
    </TripProvider>
  );
}

function TripShell() {
  const { trip, stops, isClosed, actor, presence, members, pendingWrites, activity } = useTrip();
  const online = useOnline(presence, actor.uid);
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const [expenseSheet, setExpenseSheet] = useState<ExpenseSheetState>(null);
  const [invite, setInvite] = useState(params.get('invite') === '1');
  const view = location.pathname.split('/')[3] ?? 'route';
  const isOffline = useOffline();

  // Presence: tell others I am here, every 30 s while the tab is visible.
  useEffect(() => {
    const beat = () => {
      if (document.visibilityState === 'visible') heartbeat(trip.id, actor, view).catch(() => undefined);
    };
    beat();
    const t = setInterval(beat, 30_000);
    document.addEventListener('visibilitychange', beat);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', beat);
    };
  }, [trip.id, actor, view]);

  // Live toasts when someone else changes the trip.
  const seen = useRef<string | null>(null);
  useEffect(() => {
    const latest = activity[0];
    if (!latest) return;
    if (seen.current && latest.id !== seen.current && latest.actorId !== actor.uid && Date.now() - latest.ts < 60_000) {
      toast(`${latest.actorName} ${latest.text}`, { icon: <Avatar id={latest.actorId} name={latest.actorName} size={22} /> });
    }
    seen.current = latest.id;
  }, [activity, actor.uid]);

  const openAdd = () => setExpenseSheet({ mode: 'new' });

  return (
    <div className="min-h-dvh pb-28 md:pb-10">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto max-w-5xl px-4 pt-3 pb-4 md:px-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <Link to="/" className="grid size-10 place-items-center rounded-full text-muted hover:bg-surface-2 md:hidden" aria-label="All trips">
                <ArrowLeft className="size-5" />
              </Link>
              <span className="hidden md:block">
                <Logo />
              </span>
            </div>
            <div className="flex items-center gap-1">
              {online.length > 0 ? (
                <div className="mr-1 flex -space-x-2" aria-label={`${online.map((o) => o.name).join(', ')} ${online.length === 1 ? 'is' : 'are'} viewing now`}>
                  {online.slice(0, 3).map((o) => (
                    <span key={o.id} className="relative rounded-full ring-2 ring-surface" title={`${o.name} is here`}>
                      <Avatar id={o.id} name={o.name} size={28} />
                      <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full bg-owed ring-2 ring-surface" />
                    </span>
                  ))}
                </div>
              ) : null}
              <NavLink
                to={`/trip/${trip.id}/activity`}
                className={({ isActive }) =>
                  cn('grid size-10 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-text', isActive && 'bg-surface-2 text-text')
                }
                aria-label="Activity"
              >
                <History className="size-5" />
              </NavLink>
              <button
                type="button"
                onClick={() => setInvite(true)}
                className="grid size-10 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-text"
                aria-label="Invite people"
              >
                <Share2 className="size-5" />
              </button>
              <ThemeToggle />
              <AccountMenu />
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
            <div className="min-w-0">
              <h1 className="flex flex-wrap items-center gap-2 text-[1.75rem] font-extrabold md:text-4xl">
                <span className="truncate">{trip.name}</span>
                {isClosed ? <Badge tone="owed">Settled</Badge> : null}
                {trip.isDemo ? <Badge tone="brand">Demo</Badge> : null}
              </h1>
              <p className="mt-0.5 text-muted">
                {fmtRange(trip.startDate, trip.endDate)}, {members.length} {members.length === 1 ? 'person' : 'people'}, {stops.length}{' '}
                {stops.length === 1 ? 'stop' : 'stops'}
              </p>
            </div>
            {stops.length > 1 ? <RouteLine stops={stops} className="w-full max-w-xs" /> : null}
          </div>

          <nav aria-label="Trip sections" className="mt-4 hidden gap-1 md:flex">
            {TABS.map((t) => (
              <NavLink
                key={t.to}
                to={`/trip/${trip.id}/${t.to}`}
                className={({ isActive }) =>
                  cn(
                    'inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition',
                    isActive ? 'bg-primary text-on-primary' : 'text-muted hover:bg-surface-2 hover:text-text',
                  )
                }
              >
                <t.icon className="size-4" aria-hidden />
                {t.label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>

      {isOffline || pendingWrites ? (
        <div role="status" className="bg-warn-soft px-4 py-2 text-center text-sm font-medium text-warn">
          <WifiOff className="mr-1.5 inline size-4" aria-hidden />
          {isOffline ? 'You are offline. Changes are saved on this device and sync when you reconnect.' : 'Syncing your changes…'}
        </div>
      ) : null}
      {isClosed ? (
        <div className="bg-owed-soft px-4 py-2 text-center text-sm font-medium text-owed">
          This trip is closed. The route and expenses are read-only; you can still record payments.
        </div>
      ) : null}

      <main className="mx-auto max-w-5xl px-4 pt-5 md:px-6">
        <Suspense fallback={<Skeleton className="h-64" />}>
          <Routes>
            <Route index element={<Navigate to={`/trip/${trip.id}/${isClosed ? 'summary' : 'route'}`} replace />} />
            <Route path="route" element={<RouteTab />} />
            <Route path="expenses" element={<ExpensesTab onAdd={openAdd} onEdit={(e) => setExpenseSheet({ mode: 'edit', expense: e })} />} />
            <Route path="balances" element={<BalancesTab />} />
            <Route path="people" element={<PeopleTab onInvite={() => setInvite(true)} />} />
            <Route path="summary" element={<SummaryTab />} />
            <Route path="activity" element={<ActivityTab />} />
            <Route path="*" element={<Navigate to={`/trip/${trip.id}/route`} replace />} />
          </Routes>
        </Suspense>
      </main>

      {!isClosed ? (
        <button
          type="button"
          onClick={openAdd}
          className="fixed right-4 bottom-[5.5rem] z-20 inline-flex h-14 items-center gap-2 rounded-full bg-accent px-5 font-semibold text-on-accent shadow-[0_10px_30px_-8px_rgb(242_160_7/0.7)] transition active:scale-95 md:right-8 md:bottom-8"
        >
          <Plus className="size-5" aria-hidden /> Add expense
        </button>
      ) : null}

      <nav aria-label="Trip sections" className="safe-bottom fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface/95 backdrop-blur md:hidden">
        <ul className="grid grid-cols-5">
          {TABS.map((t) => (
            <li key={t.to}>
              <NavLink
                to={`/trip/${trip.id}/${t.to}`}
                className={({ isActive }) =>
                  cn('flex flex-col items-center gap-0.5 pt-2 pb-1 text-[11px] font-semibold', isActive ? 'text-text' : 'text-faint')
                }
              >
                {({ isActive }) => (
                  <>
                    <span className={cn('grid h-7 w-12 place-items-center rounded-full transition', isActive && 'bg-surface-2')}>
                      <t.icon className="size-5" aria-hidden />
                    </span>
                    {t.label}
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <ExpenseSheet state={expenseSheet} onClose={() => setExpenseSheet(null)} />
      <InviteSheet
        open={invite}
        onClose={() => {
          setInvite(false);
          if (params.has('invite')) setParams({}, { replace: true });
        }}
      />
    </div>
  );
}

function useOffline() {
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && !navigator.onLine);
  useEffect(() => {
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return offline;
}

function TripSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading trip">
      <div className="border-b border-line bg-surface">
        <div className="mx-auto max-w-5xl space-y-3 px-4 py-5 md:px-6">
          <Skeleton className="h-8 w-28" />
          <Skeleton className="h-9 w-64" />
          <Skeleton className="h-4 w-48" />
        </div>
      </div>
      <div className="mx-auto max-w-5xl space-y-3 px-4 pt-5 md:px-6">
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
      </div>
    </div>
  );
}
