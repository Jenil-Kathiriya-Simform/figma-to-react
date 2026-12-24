import type { AuthState } from './slices/authSlice';
import type { ThemeMode } from './slices/themeSlice';

const SESSION_KEY = 'app.session';
const THEME_KEY = 'app.theme';

// Mock-mode session persistence. When a real API is connected, prefer an
// httpOnly cookie set by the server over storing tokens in localStorage.

function read(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? undefined : (JSON.parse(raw) as unknown);
  } catch {
    return undefined;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be unavailable (private mode, quota); persistence is best effort.
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function loadSession(): AuthState | undefined {
  const value = read(SESSION_KEY);
  if (!isRecord(value) || typeof value.token !== 'string' || !isRecord(value.user))
    return undefined;
  const { id, name, email } = value.user;
  if (typeof id !== 'string' || typeof name !== 'string' || typeof email !== 'string') {
    return undefined;
  }
  return { token: value.token, user: { id, name, email } };
}

export function loadThemeMode(): ThemeMode | undefined {
  const value = read(THEME_KEY);
  return value === 'light' || value === 'dark' || value === 'system' ? value : undefined;
}

let lastSession: AuthState | undefined;
let lastTheme: ThemeMode | undefined;

export function persistAppState(state: { auth: AuthState; theme: { mode: ThemeMode } }): void {
  if (state.auth !== lastSession) {
    lastSession = state.auth;
    if (state.auth.token) write(SESSION_KEY, state.auth);
    else localStorage.removeItem(SESSION_KEY);
  }
  if (state.theme.mode !== lastTheme) {
    lastTheme = state.theme.mode;
    write(THEME_KEY, state.theme.mode);
  }
}
