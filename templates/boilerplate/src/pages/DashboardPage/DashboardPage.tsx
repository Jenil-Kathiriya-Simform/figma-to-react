// @figma-to-react:placeholder — shows the loading / error / success pattern for API data.
import { PageMeta } from '@/components/common/PageMeta';
import { PageLoader } from '@/components/common/PageLoader';
import { useAuth } from '@/hooks/useAuth';
import { useGetCurrentUserQuery } from '@/services/authApi';

export function DashboardPage() {
  const { logout } = useAuth();
  const { data: user, isLoading, isError, refetch } = useGetCurrentUserQuery(undefined);

  if (isLoading) return <PageLoader />;

  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-3xl flex-col justify-center gap-6 p-6">
      <PageMeta title="Dashboard" description="Your account overview." />
      <h1 className="text-3xl font-bold">Dashboard</h1>

      {isError || !user ? (
        <div role="alert" className="flex flex-col items-start gap-2">
          <p className="text-danger">We couldn’t load your profile.</p>
          <button type="button" onClick={() => void refetch()} className="text-primary underline">
            Try again
          </button>
        </div>
      ) : (
        <p className="text-lg">
          Signed in as <strong>{user.name}</strong> ({user.email})
        </p>
      )}

      <button
        type="button"
        onClick={logout}
        className="self-start rounded border border-border px-4 py-2 font-medium"
      >
        Sign out
      </button>
    </main>
  );
}
