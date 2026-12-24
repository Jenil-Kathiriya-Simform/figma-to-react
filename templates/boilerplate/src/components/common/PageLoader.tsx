import { env } from '@/config/env';

/** Fallback shown while a lazily loaded page or its data is loading. */
export function PageLoader() {
  return (
    <div role="status" aria-live="polite" className="flex min-h-dvh items-center justify-center">
      {/* Keep a document title while the page loads (WCAG 2.4.2). */}
      <title>{`Loading… | ${env.appName}`}</title>
      <span
        aria-hidden="true"
        className="size-8 animate-spin rounded-full border-4 border-border border-t-primary"
      />
      <span className="sr-only">Loading…</span>
    </div>
  );
}
