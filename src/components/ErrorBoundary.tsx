import { Component, type ErrorInfo, type ReactNode } from 'react';

interface State {
  error: Error | null;
}

/** Last line of defence: show a recovery screen instead of a blank page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('TripSplit crashed', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <main className="mx-auto max-w-md px-5 pt-24 text-center">
        <h1 className="text-2xl font-extrabold">Something broke on this screen</h1>
        <p className="mt-2 text-muted">Your trip data is safe. Reload the page to continue.</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-6 h-10 rounded-xl bg-primary px-5 font-semibold text-on-primary"
        >
          Reload
        </button>
      </main>
    );
  }
}
