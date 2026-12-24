import { isRouteErrorResponse, Link, useRouteError } from 'react-router';
import { paths } from '@/routes/paths';
import { PageMeta } from './PageMeta';

/** Error boundary for the route tree: render errors and failed lazy imports land here. */
export function RouteError() {
  const error = useRouteError();
  const message = isRouteErrorResponse(error)
    ? `${String(error.status)} ${error.statusText}`
    : 'Something went wrong.';

  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-4 p-6">
      <PageMeta title="Error" description="An unexpected error occurred." />
      <h1 className="text-2xl font-semibold">We hit a problem</h1>
      <p className="text-on-surface-muted">{message}</p>
      <Link to={paths.home} className="text-primary underline">
        Go to the home page
      </Link>
    </main>
  );
}
