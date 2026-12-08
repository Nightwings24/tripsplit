import { initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import {
  connectFirestoreEmulator,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';

const env = import.meta.env;

export const useEmulators = env.VITE_USE_EMULATORS === 'true';

const config = {
  apiKey: env.VITE_FIREBASE_API_KEY || 'demo-api-key',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || 'demo-tripsplit.firebaseapp.com',
  projectId: env.VITE_FIREBASE_PROJECT_ID || 'demo-tripsplit',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID || 'demo-app-id',
};

/** True when a real Firebase project is configured (AI features need one). */
export const hasRealProject = Boolean(env.VITE_FIREBASE_PROJECT_ID) && !useEmulators;

export const app: FirebaseApp = initializeApp(config);
export const auth: Auth = getAuth(app);

/**
 * Firestore with an offline cache shared across tabs: the trip keeps working
 * on patchy mobile networks and writes sync when the connection returns.
 */
export const db: Firestore = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});

if (useEmulators) {
  const host = env.VITE_EMULATOR_HOST || '127.0.0.1';
  connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, host, 8080);
}

/**
 * App Check protects backend quotas (Gemini) from abuse. Loaded lazily and
 * optional. Supports Google Cloud Fraud Defense (reCAPTCHA Enterprise, the
 * recommended provider) and classic reCAPTCHA v3.
 */
export async function initAppCheck(): Promise<void> {
  if (useEmulators) return;
  const enterpriseKey = env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY;
  const v3Key = env.VITE_RECAPTCHA_SITE_KEY;
  if (!enterpriseKey && !v3Key) return;
  const { initializeAppCheck, ReCaptchaEnterpriseProvider, ReCaptchaV3Provider } = await import('firebase/app-check');
  initializeAppCheck(app, {
    provider: enterpriseKey ? new ReCaptchaEnterpriseProvider(enterpriseKey) : new ReCaptchaV3Provider(v3Key!),
    isTokenAutoRefreshEnabled: true,
  });
}
