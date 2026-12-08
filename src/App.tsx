import { lazy, Suspense } from 'react';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { AuthProvider } from '@/hooks/useAuth';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { Skeleton } from '@/components/ui/misc';
import { HomePage } from '@/pages/HomePage';

const NewTripPage = lazy(() => import('@/pages/NewTripPage').then((m) => ({ default: m.NewTripPage })));
const JoinPage = lazy(() => import('@/pages/JoinPage').then((m) => ({ default: m.JoinPage })));
const TripPage = lazy(() => import('@/pages/TripPage').then((m) => ({ default: m.TripPage })));

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2">
            Skip to content
          </a>
          <div id="main">
            <Suspense fallback={<PageFallback />}>
              <Routes>
                <Route path="/" element={<HomePage />} />
                <Route path="/new" element={<NewTripPage />} />
                <Route path="/join/:code" element={<JoinPage />} />
                <Route path="/trip/:tripId/*" element={<TripPage />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </div>
          <Toaster position="top-center" richColors closeButton toastOptions={{ style: { fontFamily: 'inherit' } }} />
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}

function PageFallback() {
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-6" aria-busy="true">
      <Skeleton className="h-8 w-40" />
      <Skeleton className="h-32" />
    </div>
  );
}

function NotFound() {
  return (
    <main className="mx-auto max-w-md px-5 pt-24 text-center">
      <h1 className="text-3xl font-extrabold">This page is off the route</h1>
      <p className="mt-2 text-muted">The link may be mistyped or the trip was deleted.</p>
      <Link to="/" className="mt-6 inline-block font-semibold text-brand">
        Go to your trips
      </Link>
    </main>
  );
}
