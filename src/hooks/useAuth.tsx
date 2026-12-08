import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { watchAuth, type User } from '@/services/auth';
import type { Actor } from '@/services/tripService';

interface AuthState {
  user: User | null;
  loading: boolean;
  actor: Actor | null;
}

const AuthContext = createContext<AuthState>({ user: null, loading: true, actor: null });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(
    () =>
      watchAuth((u) => {
        setUser(u);
        setName(u?.displayName ?? null); // display name can change on the same user object
        setLoading(false);
      }),
    [],
  );

  const value = useMemo<AuthState>(
    () => ({
      user,
      loading,
      actor: user ? { uid: user.uid, name: name || 'Traveller' } : null,
    }),
    [user, loading, name],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
