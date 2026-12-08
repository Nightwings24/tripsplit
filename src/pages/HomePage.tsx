import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Compass, Plus, Ticket, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Badge, EmptyState, Skeleton } from '@/components/ui/misc';
import { SignInSheet } from '@/features/auth/SignInSheet';
import { useAuth } from '@/hooks/useAuth';
import { useMyTrips } from '@/hooks/useTripData';
import { createDemoTrip } from '@/services/demo';
import { errorMessage, fmtRange } from '@/lib/utils';
import { AppHeader } from '@/components/AppHeader';
import { HeroRoute } from '@/components/HeroRoute';

type Pending = 'create' | 'demo' | null;

export function HomePage() {
  const { user, loading, actor } = useAuth();
  const navigate = useNavigate();
  const [signIn, setSignIn] = useState<Pending>(null);
  const [demoBusy, setDemoBusy] = useState(false);
  const [demoAfterSignIn, setDemoAfterSignIn] = useState(false);

  async function startDemo() {
    if (!actor) {
      setSignIn('demo');
      return;
    }
    setDemoBusy(true);
    try {
      const id = await createDemoTrip(actor);
      navigate(`/trip/${id}`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDemoBusy(false);
    }
  }

  function afterSignIn() {
    const next = signIn;
    setSignIn(null);
    if (next === 'create') navigate('/new');
    if (next === 'demo') setDemoAfterSignIn(true);
  }

  // Start the demo once the auth listener has delivered the new user.
  useEffect(() => {
    if (demoAfterSignIn && actor) {
      setDemoAfterSignIn(false);
      void startDemo();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demoAfterSignIn, actor]);

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 p-6">
        <Skeleton className="h-10 w-40" />
        <Skeleton className="h-40" />
      </div>
    );
  }

  return (
    <>
      <AppHeader />
      {user ? (
        <Dashboard uid={user.uid} onDemo={startDemo} demoBusy={demoBusy} />
      ) : (
        <Landing onStart={() => setSignIn('create')} onDemo={startDemo} demoBusy={demoBusy} />
      )}
      <SignInSheet
        open={signIn !== null}
        onClose={() => setSignIn(null)}
        onSignedIn={afterSignIn}
        reason={signIn === 'demo' ? 'You will be the trip admin in the demo.' : undefined}
      />
    </>
  );
}

function Landing({ onStart, onDemo, demoBusy }: { onStart: () => void; onDemo: () => void; demoBusy: boolean }) {
  return (
    <main className="mx-auto max-w-5xl px-5 pb-20">
      <section className="grid items-center gap-10 pt-6 md:grid-cols-[1.1fr_1fr] md:pt-14">
        <div>
          <h1 className="text-[2.6rem] leading-[1.02] font-extrabold sm:text-6xl">
            Plan the route.
            <br />
            Split the bill.
            <br />
            Stay friends.
          </h1>
          <p className="mt-5 max-w-md text-lg text-muted">
            A shared trip planner for groups: stops and travel modes, expenses as you go, and a fair settlement in the
            fewest payments. People who join late or leave early only pay for their part.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Button size="lg" onClick={onStart}>
              <Plus className="size-5" /> Plan a trip
            </Button>
            <Button size="lg" variant="secondary" onClick={onDemo} loading={demoBusy}>
              Open the Rajasthan demo
            </Button>
          </div>
          <JoinByCode className="mt-6" />
        </div>
        <HeroRoute />
      </section>

      <section className="mt-20 grid gap-8 sm:grid-cols-3" aria-label="How it works">
        {[
          {
            icon: <Compass className="size-5" />,
            title: 'Plan together',
            body: 'Add stops anywhere in the route, pick train, cab, bus, flight, bike or walk for each leg. Everyone sees changes live.',
          },
          {
            icon: <Users className="size-5" />,
            title: 'Fair to everyone',
            body: 'Joined on Day 4? You are not charged for Day 1 dinner. Left early? Later costs skip you. Admins can override.',
          },
          {
            icon: <Ticket className="size-5" />,
            title: 'Settle in one go',
            body: 'Totals, charts by category and day, and a settlement plan proven to use the fewest payments. Pay by UPI.',
          },
        ].map((f) => (
          <div key={f.title}>
            <div className="mb-3 grid size-10 place-items-center rounded-xl bg-accent text-on-accent">{f.icon}</div>
            <h2 className="text-lg font-bold">{f.title}</h2>
            <p className="mt-1 text-muted">{f.body}</p>
          </div>
        ))}
      </section>
    </main>
  );
}

function Dashboard({ uid, onDemo, demoBusy }: { uid: string; onDemo: () => void; demoBusy: boolean }) {
  const { trips, error } = useMyTrips(uid);
  const active = trips?.filter((t) => t.status === 'active') ?? [];
  const closed = trips?.filter((t) => t.status === 'closed') ?? [];

  return (
    <main className="mx-auto max-w-3xl px-5 pb-24">
      <div className="flex flex-wrap items-end justify-between gap-3 pt-4">
        <h1 className="text-3xl font-extrabold">Your trips</h1>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={onDemo} loading={demoBusy}>
            Rajasthan demo
          </Button>
          <Link
            to="/new"
            className="inline-flex h-10 items-center gap-2 rounded-[var(--radius-control)] bg-primary px-4 font-semibold text-on-primary hover:opacity-90"
          >
            <Plus className="size-4" /> New trip
          </Link>
        </div>
      </div>
      <JoinByCode className="mt-5" />

      {error ? <p className="mt-6 text-owes">{error}</p> : null}
      {trips === null && !error ? (
        <div className="mt-6 space-y-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : null}

      {trips && trips.length === 0 ? (
        <EmptyState
          className="card mt-6"
          icon={<Compass className="size-6" />}
          title="No trips yet"
          body="Plan a new trip and share the link with your group, or open the demo to see a finished trip with a late joiner."
          action={
            <Link to="/new" className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 font-semibold text-on-primary">
              <Plus className="size-4" /> Plan a trip
            </Link>
          }
        />
      ) : null}

      {active.length > 0 ? <TripList title="Upcoming and ongoing" trips={active} /> : null}
      {closed.length > 0 ? <TripList title="Settled" trips={closed} /> : null}
    </main>
  );
}

function TripList({ title, trips }: { title: string; trips: NonNullable<ReturnType<typeof useMyTrips>['trips']> }) {
  return (
    <section className="mt-8">
      <h2 className="mb-3 text-sm font-semibold text-muted">{title}</h2>
      <ul className="space-y-3">
        {trips.map((t) => (
          <li key={t.id}>
            <Link
              to={`/trip/${t.id}`}
              className="card group flex items-center gap-4 p-4 transition hover:border-faint"
            >
              <span
                aria-hidden
                className="grid size-12 shrink-0 place-items-center rounded-2xl font-display text-lg font-extrabold"
                style={{ background: `hsl(${t.coverHue} 75% 90%)`, color: `hsl(${t.coverHue} 60% 28%)` }}
              >
                {t.name.trim()[0]?.toUpperCase() ?? 'T'}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="truncate font-display text-lg font-bold">{t.name}</span>
                  {t.isDemo ? <Badge tone="brand">Demo</Badge> : null}
                  {t.status === 'closed' ? <Badge tone="owed">Settled</Badge> : null}
                </span>
                <span className="block truncate text-sm text-muted">
                  {[t.origin && t.destination ? `${t.origin} to ${t.destination}` : null, fmtRange(t.startDate, t.endDate), `${t.memberIds.length} ${t.memberIds.length === 1 ? 'member' : 'members'}`]
                    .filter(Boolean)
                    .join(', ')}
                </span>
              </span>
              <ArrowRight className="size-5 text-faint transition group-hover:translate-x-0.5 group-hover:text-text" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function JoinByCode({ className }: { className?: string }) {
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  function submit(e: FormEvent) {
    e.preventDefault();
    const clean = code.trim().toUpperCase();
    if (clean) navigate(`/join/${clean}`);
  }
  return (
    <form onSubmit={submit} className={className} aria-label="Join a trip with a code">
      <label htmlFor="join-code" className="label">
        Got a join code from a friend?
      </label>
      <div className="flex max-w-sm gap-2">
        <input
          id="join-code"
          className="field font-semibold tracking-[0.2em] uppercase placeholder:tracking-normal placeholder:normal-case"
          placeholder="6-letter code"
          value={code}
          maxLength={10}
          autoCapitalize="characters"
          autoComplete="off"
          onChange={(e) => setCode(e.target.value)}
        />
        <Button type="submit" variant="secondary" disabled={code.trim().length < 4}>
          Join
        </Button>
      </div>
    </form>
  );
}
