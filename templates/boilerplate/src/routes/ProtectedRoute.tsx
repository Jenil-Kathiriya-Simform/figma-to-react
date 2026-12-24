import { Navigate, Outlet, useLocation } from 'react-router';
import { useAppSelector } from '@/store/hooks';
import { selectIsAuthenticated } from '@/store/slices/authSlice';
import { authRedirects } from './paths';

/** Renders child routes only for signed-in users; remembers where they were headed. */
export function ProtectedRoute() {
  const isAuthenticated = useAppSelector(selectIsAuthenticated);
  const location = useLocation();

  if (!isAuthenticated) {
    return <Navigate to={authRedirects.login} replace state={{ from: location.pathname }} />;
  }
  return <Outlet />;
}
