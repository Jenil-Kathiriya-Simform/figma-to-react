import type { LoginResponse, User } from '@/types/auth';
import { mockUsers } from './data/users';

export interface MockRequest {
  params: Record<string, string>;
  body: unknown;
  token: string | null;
}

export interface MockResponse {
  status: number;
  data: unknown;
}

export interface MockRoute {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Path relative to the API base URL; `:name` segments become params. */
  path: string;
  handle: (request: MockRequest) => MockResponse;
}

const TOKEN_PREFIX = 'mock-token-';

function isLoginBody(body: unknown): body is { email: string; password: string } {
  if (typeof body !== 'object' || body === null) return false;
  const { email, password } = body as Record<string, unknown>;
  return typeof email === 'string' && typeof password === 'string';
}

function userForToken(token: string | null): User | undefined {
  if (!token?.startsWith(TOKEN_PREFIX)) return undefined;
  const id = token.slice(TOKEN_PREFIX.length);
  return mockUsers.find((user) => user.id === id);
}

/**
 * Typed mock API. Each page's endpoints get handlers here until the real API exists.
 * Mock sign-in: any user in data/users.ts with any password of 8+ characters.
 */
export const mockRoutes: readonly MockRoute[] = [
  {
    method: 'POST',
    path: '/auth/login',
    handle: ({ body }) => {
      const user = isLoginBody(body) ? mockUsers.find((u) => u.email === body.email) : undefined;
      if (!user || !isLoginBody(body) || body.password.length < 8) {
        return { status: 401, data: { message: 'Invalid email or password' } };
      }
      const data: LoginResponse = { token: `${TOKEN_PREFIX}${user.id}`, user };
      return { status: 200, data };
    },
  },
  {
    method: 'GET',
    path: '/auth/me',
    handle: ({ token }) => {
      const user = userForToken(token);
      return user
        ? { status: 200, data: user }
        : { status: 401, data: { message: 'Not signed in' } };
    },
  },
];
