import { Link } from 'react-router';
import { PageMeta } from '@/components/common/PageMeta';
import { paths } from '@/routes/paths';

export function NotFoundPage() {
  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-4 p-6">
      <PageMeta title="Page not found" description="The page you are looking for does not exist." />
      <h1 className="text-3xl font-bold">Page not found</h1>
      <p className="text-on-surface-muted">The page you are looking for does not exist.</p>
      <Link to={paths.home} className="text-primary underline">
        Go to the home page
      </Link>
    </main>
  );
}
