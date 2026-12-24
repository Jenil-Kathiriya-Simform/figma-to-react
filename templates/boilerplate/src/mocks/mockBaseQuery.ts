import type { BaseQueryFn, FetchArgs, FetchBaseQueryError } from '@reduxjs/toolkit/query';
import { env } from '@/config/env';
import type { RootState } from '@/store';
import { mockRoutes } from './handlers';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function match(pattern: string, path: string): Record<string, string> | null {
  const patternParts = pattern.split('/').filter(Boolean);
  const pathParts = path.split('/').filter(Boolean);
  if (patternParts.length !== pathParts.length) return null;
  const params: Record<string, string> = {};
  for (const [i, part] of patternParts.entries()) {
    const actual = pathParts[i] ?? '';
    if (part.startsWith(':')) params[part.slice(1)] = decodeURIComponent(actual);
    else if (part !== actual) return null;
  }
  return params;
}

/** RTK Query base query that answers requests from src/mocks/handlers.ts. */
export const mockBaseQuery: BaseQueryFn<string | FetchArgs, unknown, FetchBaseQueryError> = async (
  args,
  api,
) => {
  const url = typeof args === 'string' ? args : args.url;
  const method = (typeof args === 'string' ? 'GET' : (args.method ?? 'GET')).toUpperCase();
  const body: unknown = typeof args === 'string' ? undefined : args.body;
  const path = url.split('?')[0] ?? url;

  await delay(env.mockDelayMs);

  for (const route of mockRoutes) {
    if (route.method !== method) continue;
    const params = match(route.path, path);
    if (!params) continue;
    const { token } = (api.getState() as RootState).auth;
    const result = route.handle({ params, body, token });
    return result.status >= 400
      ? { error: { status: result.status, data: result.data } }
      : { data: result.data };
  }

  return { error: { status: 404, data: { message: `No mock handler for ${method} ${path}` } } };
};
