import {
  GoogleAuthProvider,
  linkWithPopup,
  onAuthStateChanged,
  signInAnonymously,
  signInWithPopup,
  signOut as fbSignOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db } from './firebase';

export type { User };

/**
 * Auth state plus profile changes. Firebase does not re-emit auth state when
 * only the display name changes, so profile updates notify listeners here.
 */
const profileListeners = new Set<() => void>();
const notifyProfile = () => profileListeners.forEach((l) => l());

export function watchAuth(cb: (user: User | null) => void): () => void {
  const onProfile = () => cb(auth.currentUser);
  profileListeners.add(onProfile);
  const unsub = onAuthStateChanged(auth, cb);
  return () => {
    profileListeners.delete(onProfile);
    unsub();
  };
}

/** Start as a guest with just a name: fastest way into a trip from a shared link. */
export async function signInAsGuest(name: string): Promise<User> {
  const cred = await signInAnonymously(auth);
  await updateProfile(cred.user, { displayName: name.trim() });
  notifyProfile();
  await saveProfile(cred.user, name.trim());
  return cred.user;
}

/**
 * Sign in with Google. A guest who signs in keeps their account and trips:
 * the anonymous account is upgraded in place.
 */
export async function signInWithGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  const current = auth.currentUser;
  if (current?.isAnonymous) {
    try {
      const cred = await linkWithPopup(current, provider);
      await saveProfile(cred.user, cred.user.displayName ?? current.displayName ?? 'Traveller');
      return cred.user;
    } catch (err) {
      // The Google account already exists: sign in to it instead.
      if ((err as { code?: string }).code !== 'auth/credential-already-in-use') throw err;
    }
  }
  const cred = await signInWithPopup(auth, provider);
  await saveProfile(cred.user, cred.user.displayName ?? 'Traveller');
  return cred.user;
}

export async function renameSelf(name: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  await updateProfile(user, { displayName: name.trim() });
  notifyProfile();
  await saveProfile(user, name.trim());
}

export const signOut = () => fbSignOut(auth);

async function saveProfile(user: User, name: string) {
  await setDoc(
    doc(db, 'users', user.uid),
    { displayName: name, photoURL: user.photoURL ?? null, updatedAt: serverTimestamp() },
    { merge: true },
  ).catch(() => undefined);
}
