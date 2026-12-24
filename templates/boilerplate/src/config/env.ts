const raw = import.meta.env;

function toNumber(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

/**
 * True only when VITE_USE_MOCKS is exactly "true". Mocks are opt-in: `.env.development`
 * enables them for `npm run dev`; production builds never load that file, so a build
 * uses the real API unless the variable is set explicitly for that build.
 *
 * Read `import.meta.env.VITE_USE_MOCKS` directly (not through `raw`) so Vite replaces it
 * with a literal and the bundler can drop the mock layer from builds that don't use it.
 */
export const USE_MOCKS = import.meta.env.VITE_USE_MOCKS === 'true';

/** Typed, defaulted access to build-time environment variables. */
export const env = {
  appName: raw.VITE_APP_NAME ?? 'App',
  apiBaseUrl: raw.VITE_API_BASE_URL ?? '/api',
  useMocks: USE_MOCKS,
  mockDelayMs: toNumber(raw.VITE_MOCK_DELAY_MS, 300),
} as const;
