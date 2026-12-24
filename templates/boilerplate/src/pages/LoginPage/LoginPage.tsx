// @figma-to-react:placeholder — replaced when the design's sign-in page is built.
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { useLocation, useNavigate } from 'react-router';
import { PageMeta } from '@/components/common/PageMeta';
import { env } from '@/config/env';
import { authRedirects } from '@/routes/paths';
import { useLoginMutation } from '@/services/authApi';
import { loginSchema, type LoginFormValues } from './loginSchema';

function redirectTarget(state: unknown): string {
  if (typeof state === 'object' && state !== null && 'from' in state) {
    const { from } = state;
    if (typeof from === 'string' && from.startsWith('/')) return from;
  }
  return authRedirects.afterLogin;
}

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [login, { isLoading, isError }] = useLoginMutation();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      await login(values).unwrap();
      await navigate(redirectTarget(location.state), { replace: true });
    } catch {
      // The mutation's isError flag renders the message below.
    }
  });

  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 p-6">
      <PageMeta title="Sign in" description="Sign in to your account to continue." />
      <h1 className="text-3xl font-bold">Sign in</h1>

      <form noValidate onSubmit={(event) => void onSubmit(event)} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <label htmlFor="email" className="font-medium">
            Email
          </label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={errors.email ? 'email-error' : undefined}
            className="rounded border border-border bg-surface px-3 py-2"
            {...register('email')}
          />
          {errors.email && (
            <p id="email-error" className="text-sm text-danger">
              {errors.email.message}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="password" className="font-medium">
            Password
          </label>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            aria-invalid={errors.password ? true : undefined}
            aria-describedby={errors.password ? 'password-error' : undefined}
            className="rounded border border-border bg-surface px-3 py-2"
            {...register('password')}
          />
          {errors.password && (
            <p id="password-error" className="text-sm text-danger">
              {errors.password.message}
            </p>
          )}
        </div>

        {isError && (
          <p role="alert" className="text-sm text-danger">
            Invalid email or password.
          </p>
        )}

        <button
          type="submit"
          disabled={isLoading}
          className="rounded bg-primary px-4 py-2 font-medium text-on-primary disabled:opacity-60"
        >
          {isLoading ? 'Signing in…' : 'Sign in'}
        </button>
      </form>

      {env.useMocks && (
        <p className="text-sm text-on-surface-muted">
          Mock mode: sign in as <code>alex@example.com</code> with any password of 8+ characters.
        </p>
      )}
    </main>
  );
}
