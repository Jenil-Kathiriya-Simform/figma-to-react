import { Navigate, Outlet } from 'react-router';
import { useAppSelector } from '@/store/hooks';
import { selectIsAuthenticated } from '@/store/slices/authSlice';
import { authRedirects } from './paths';

/** Renders child routes only for signed-out users (login, sign-up). */
export function GuestRoute() {
  const isAuthenticated = useAppSelector(selectIsAuthenticated);

  if (isAuthenticated) return <Navigate to={authRedirects.afterLogin} replace />;
  return <Outlet />;
}
