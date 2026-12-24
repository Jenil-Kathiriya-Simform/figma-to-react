import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';
import { env } from '@/config/env';
import { mockBaseQuery } from '@/mocks/mockBaseQuery';
import type { RootState } from '@/store';

/**
 * The only place that knows how API requests are sent. Endpoints are injected
 * per feature (see authApi.ts). With VITE_USE_MOCKS=true requests are answered by
 * the typed handlers in src/mocks; set it to false to call VITE_API_BASE_URL.
 *
 * Components import hooks from services/*, never from RTK Query directly, so the
 * data layer can be swapped (e.g. TanStack Query) without touching components.
 */
const httpBaseQuery = fetchBaseQuery({
  baseUrl: env.apiBaseUrl,
  prepareHeaders: (headers, { getState }) => {
    const { token } = (getState() as RootState).auth;
    if (token) headers.set('Authorization', `Bearer ${token}`);
    return headers;
  },
});

export const baseApi = createApi({
  reducerPath: 'api',
  baseQuery: env.useMocks ? mockBaseQuery : httpBaseQuery,
  tagTypes: ['CurrentUser'],
  endpoints: () => ({}),
});
