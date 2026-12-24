import {
  createApi,
  fetchBaseQuery,
  type BaseQueryFn,
  type FetchArgs,
  type FetchBaseQueryError,
} from '@reduxjs/toolkit/query/react';
import { env } from '@/config/env';
import type { RootState } from '@/store';

/**
 * The only place that knows how API requests are sent. Endpoints are injected
 * per feature (see authApi.ts). Requests go to VITE_API_BASE_URL unless
 * VITE_USE_MOCKS=true, in which case the typed handlers in src/mocks answer them.
 *
 * Components import hooks from services/*, never from RTK Query directly, so the
 * data layer can be swapped (e.g. TanStack Query) without touching components.
 */
type AppBaseQuery = BaseQueryFn<string | FetchArgs, unknown, FetchBaseQueryError>;

const httpBaseQuery: AppBaseQuery = fetchBaseQuery({
  baseUrl: env.apiBaseUrl,
  prepareHeaders: (headers, { getState }) => {
    const { token } = (getState() as RootState).auth;
    if (token) headers.set('Authorization', `Bearer ${token}`);
    return headers;
  },
});

/** Loads the mock layer on first use; builds without VITE_USE_MOCKS=true don't contain it. */
const mockBaseQuery: AppBaseQuery = async (args, api, extraOptions) => {
  const mocks = await import('@/mocks/mockBaseQuery');
  return mocks.mockBaseQuery(args, api, extraOptions);
};

export const baseApi = createApi({
  reducerPath: 'api',
  // Inline literal check so Vite's replacement lets the bundler remove the unused branch.
  baseQuery: import.meta.env.VITE_USE_MOCKS === 'true' ? mockBaseQuery : httpBaseQuery,
  tagTypes: ['CurrentUser'],
  endpoints: () => ({}),
});
