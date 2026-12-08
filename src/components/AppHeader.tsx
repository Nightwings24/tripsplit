import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { LogOut, Moon, Sun, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { signInWithGoogle, signOut } from '@/services/auth';
import { hasRealProject } from '@/services/firebase';
import { Avatar } from './ui/misc';
import { errorMessage } from '@/lib/utils';

export function Logo() {
  return (
    <Link to="/" className="flex items-center gap-2 rounded-lg font-display text-lg font-extrabold" aria-label="TripSplit home">
      <img src="/favicon.svg" alt="" className="size-7" />
      TripSplit
    </Link>
  );
}

export function useTheme() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0F1124' : '#1A1D3A');
  }, [dark]);
  const toggle = () =>
    setDark((d) => {
      try {
        localStorage.setItem('theme', d ? 'light' : 'dark');
      } catch {
        /* private mode */
      }
      return !d;
    });
  return { dark, toggle };
}

export function ThemeToggle() {
  const { dark, toggle } = useTheme();
  return (
    <button
      type="button"
      onClick={toggle}
      className="grid size-10 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-text"
      aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
    >
      {dark ? <Sun className="size-5" /> : <Moon className="size-5" />}
    </button>
  );
}

export function AccountMenu() {
  const { user, actor } = useAuth();
  const [open, setOpen] = useState(false);
  if (!user || !actor) return null;
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="rounded-full"
        aria-label={`Account: ${actor.name}`}
      >
        <Avatar id={user.uid} name={actor.name} size={36} />
      </button>
      {open ? (
        <>
          <button type="button" className="fixed inset-0 z-30 cursor-default" aria-label="Close menu" onClick={() => setOpen(false)} />
          <div role="menu" className="card absolute right-0 z-40 mt-2 w-64 animate-fade-in p-2 shadow-[var(--shadow-lift)]">
            <div className="px-3 py-2">
              <p className="font-semibold">{actor.name}</p>
              <p className="text-sm text-muted">{user.isAnonymous ? 'Guest on this device' : (user.email ?? 'Signed in')}</p>
            </div>
            {user.isAnonymous && hasRealProject ? (
              <MenuItem
                icon={<UserRound className="size-4" />}
                onClick={async () => {
                  try {
                    await signInWithGoogle();
                    toast.success('Google account linked. Your trips are safe on every device.');
                  } catch (err) {
                    toast.error(errorMessage(err));
                  }
                  setOpen(false);
                }}
              >
                Link Google account
              </MenuItem>
            ) : null}
            <MenuItem
              icon={<LogOut className="size-4" />}
              onClick={async () => {
                if (user.isAnonymous && !window.confirm('Guest accounts cannot sign back in. Sign out anyway?')) return;
                await signOut();
                setOpen(false);
              }}
            >
              Sign out
            </MenuItem>
          </div>
        </>
      ) : null}
    </div>
  );
}

function MenuItem({ icon, children, onClick }: { icon: ReactNode; children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium hover:bg-surface-2"
    >
      {icon}
      {children}
    </button>
  );
}

export function AppHeader() {
  return (
    <header className="mx-auto flex max-w-5xl items-center justify-between px-5 py-4">
      <Logo />
      <div className="flex items-center gap-1">
        <ThemeToggle />
        <AccountMenu />
      </div>
    </header>
  );
}
