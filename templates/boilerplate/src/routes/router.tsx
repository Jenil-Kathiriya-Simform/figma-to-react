import { createBrowserRouter, type RouteObject } from 'react-router';
import { RouteError } from '@/components/common/RouteError';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { GuestRoute } from './GuestRoute';
import { ProtectedRoute } from './ProtectedRoute';
import { RootLayout } from './RootLayout';
import { appRoutes, type RouteAccess } from './routeConfig';

function routesFor(access: RouteAccess): RouteObject[] {
  return appRoutes
    .filter((route) => route.access === access)
    .map(({ path, Component }) => ({ path, element: <Component /> }));
}

export const router = createBrowserRouter([
  {
    element: <RootLayout />,
    errorElement: <RouteError />,
    children: [
      ...routesFor('public'),
      { element: <GuestRoute />, children: routesFor('guest') },
      { element: <ProtectedRoute />, children: routesFor('protected') },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
