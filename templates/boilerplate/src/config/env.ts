const raw = import.meta.env;

function toNumber(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

/** Typed, defaulted access to build-time environment variables. */
export const env = {
  appName: raw.VITE_APP_NAME ?? 'App',
  apiBaseUrl: raw.VITE_API_BASE_URL ?? '/api',
  useMocks: (raw.VITE_USE_MOCKS ?? 'true') === 'true',
  mockDelayMs: toNumber(raw.VITE_MOCK_DELAY_MS, 300),
} as const;
