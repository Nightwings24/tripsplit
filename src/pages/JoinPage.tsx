import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Clock, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/misc';
import { AppHeader } from '@/components/AppHeader';
import { useAuth } from '@/hooks/useAuth';
import { joinTrip, lookupJoinCode, type JoinPreview } from '@/services/tripService';
import { SignInSheet } from '@/features/auth/SignInSheet';
import { errorMessage } from '@/lib/utils';

export function JoinPage() {
  const { code = '' } = useParams();
  const { actor, loading } = useAuth();
  const navigate = useNavigate();
  const [preview, setPreview] = useState<JoinPreview | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [askName, setAskName] = useState(false);

  useEffect(() => {
    if (!actor) return;
    let alive = true;
    lookupJoinCode(code)
      .then((p) => alive && setPreview(p))
      .catch(() => alive && setPreview(null));
    return () => {
      alive = false;
    };
  }, [code, actor]);

  async function join() {
    if (!actor) {
      setAskName(true);
      return;
    }
    setBusy(true);
    try {
      const tripId = await joinTrip(code, actor);
      toast.success('You joined the trip. You only share costs from now on.');
      navigate(`/trip/${tripId}`, { replace: true });
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <>
      <AppHeader />
      <main className="mx-auto max-w-md px-5 pb-24">
        <div className="card mt-6 p-6 text-center">
          <div className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl bg-accent text-on-accent">
            <Users className="size-6" />
          </div>
          {loading || (actor && preview === undefined) ? (
            <div className="space-y-3">
              <Skeleton className="mx-auto h-7 w-48" />
              <Skeleton className="mx-auto h-4 w-64" />
            </div>
          ) : actor && preview === null ? (
            <>
              <h1 className="text-2xl font-extrabold">Code not found</h1>
              <p className="mt-2 text-muted">
                No trip uses the code <strong className="tracking-widest">{code.toUpperCase()}</strong>. The admin may have
                changed it. Ask them for a fresh invite link.
              </p>
              <Link to="/" className="mt-5 inline-block font-semibold text-brand">
                Go to your trips
              </Link>
            </>
          ) : (
            <>
              <p className="text-sm font-semibold text-muted">You are invited to</p>
              <h1 className="mt-1 text-3xl font-extrabold">{preview?.tripName ?? 'a group trip'}</h1>
              <p className="mx-auto mt-3 flex max-w-xs items-start gap-2 text-left text-sm text-muted">
                <Clock className="mt-0.5 size-4 shrink-0" aria-hidden />
                Your join time is recorded. You will not be charged for expenses from before you joined, unless the admin
                adds you to one.
              </p>
              <Button size="lg" className="mt-6 w-full" onClick={join} loading={busy}>
                Join trip
              </Button>
            </>
          )}
        </div>
      </main>
      <SignInSheet
        open={askName || (!loading && !actor)}
        onClose={() => setAskName(false)}
        onSignedIn={() => setAskName(false)}
        reason="Your name is shown to the group in expenses and the settlement."
      />
    </>
  );
}
