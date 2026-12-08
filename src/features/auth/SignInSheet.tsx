import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/misc';
import { Sheet } from '@/components/ui/Sheet';
import { signInAsGuest, signInWithGoogle } from '@/services/auth';
import { hasRealProject } from '@/services/firebase';
import { errorMessage } from '@/lib/utils';

interface Props {
  open: boolean;
  onClose: () => void;
  onSignedIn?: () => void;
  reason?: string;
}

export function SignInSheet({ open, onClose, onSignedIn, reason }: Props) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState<'guest' | 'google' | null>(null);

  async function guest(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy('guest');
    try {
      await signInAsGuest(name);
      onSignedIn?.();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function google() {
    setBusy('google');
    try {
      await signInWithGoogle();
      onSignedIn?.();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title="What should the group call you?" description={reason}>
      <form onSubmit={guest} className="space-y-4 pt-2">
        <Field label="Your name" htmlFor="signin-name">
          <input
            id="signin-name"
            className="field"
            autoComplete="given-name"
            autoFocus
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Riya"
          />
        </Field>
        <Button type="submit" size="lg" className="w-full" loading={busy === 'guest'} disabled={!name.trim()}>
          Continue
        </Button>
      </form>
      {hasRealProject ? (
        <>
          <div className="my-4 flex items-center gap-3 text-sm text-faint">
            <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
          </div>
          <Button variant="secondary" size="lg" className="w-full" onClick={google} loading={busy === 'google'}>
            <GoogleMark /> Continue with Google
          </Button>
          <p className="mt-3 text-center text-xs text-faint">
            Google sign-in keeps your trips on every device. You can also link Google later.
          </p>
        </>
      ) : null}
    </Sheet>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-4" aria-hidden>
      <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.1 3.5-8.8Z" />
      <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.3a12 12 0 0 0 0 10.8l4-3.1Z" />
      <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9Z" />
    </svg>
  );
}
