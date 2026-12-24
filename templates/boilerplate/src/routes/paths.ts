/** Single source of truth for URL paths. build-page adds an entry per page. */
export const paths = {
  home: '/',
  login: '/login',
  dashboard: '/dashboard',
} as const;

/** Where the route guards send users. */
export const authRedirects = {
  /** Unauthenticated users hitting a protected route go here. */
  login: paths.login,
  /** Authenticated users hitting a guest-only route (e.g. login) go here. */
  afterLogin: paths.dashboard,
} as const;
