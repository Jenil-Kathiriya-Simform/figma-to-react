import { Suspense } from 'react';
import { Outlet, ScrollRestoration } from 'react-router';
import { PageLoader } from '@/components/common/PageLoader';
import { useApplyTheme } from '@/hooks/useApplyTheme';

/** App shell shared by every route: theme, skip link, lazy-page fallback. */
export function RootLayout() {
  useApplyTheme();

  return (
    <>
      <a
        href="#main"
        className="sr-only bg-primary text-on-primary focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:px-4 focus:py-2"
      >
        Skip to content
      </a>
      <Suspense fallback={<PageLoader />}>
        <Outlet />
      </Suspense>
      <ScrollRestoration />
    </>
  );
}
