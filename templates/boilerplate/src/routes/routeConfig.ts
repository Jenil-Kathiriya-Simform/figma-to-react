import type { ComponentType, LazyExoticComponent } from 'react';
import { lazyPage } from './lazyPage';
import { paths } from './paths';

/**
 * public:    anyone
 * guest:     only signed-out users (e.g. login); signed-in users are redirected
 * protected: only signed-in users; others are redirected to login
 */
export type RouteAccess = 'public' | 'guest' | 'protected';

export interface AppRoute {
  id: string;
  path: string;
  access: RouteAccess;
  Component: LazyExoticComponent<ComponentType>;
}

/** Route registry. build-page registers each page here; keep one entry per page id. */
export const appRoutes: readonly AppRoute[] = [
  {
    id: 'home',
    path: paths.home,
    access: 'public',
    Component: lazyPage(() => import('@/pages/HomePage'), 'HomePage'),
  },
  {
    id: 'login',
    path: paths.login,
    access: 'guest',
    Component: lazyPage(() => import('@/pages/LoginPage'), 'LoginPage'),
  },
  {
    id: 'dashboard',
    path: paths.dashboard,
    access: 'protected',
    Component: lazyPage(() => import('@/pages/DashboardPage'), 'DashboardPage'),
  },
];
