import type { Plugin } from 'vite';

/**
 * Removes `data-source-id="..."` attributes from JSX in production builds.
 *
 * Generated pages put `data-source-id` on section landmarks so validation can map
 * DOM elements to design nodes. The attributes are kept in `vite dev` and removed
 * by `vite build`. Set KEEP_SOURCE_IDS=true to keep them in a build (for example
 * to validate against `vite preview`).
 *
 * The lint rule `local/source-id-literal` guarantees the value is always a plain
 * string literal, which is what this pattern matches.
 */
const SOURCE_ID_ATTR = /\s+data-source-id=(?:"[^"]*"|'[^']*'|\{\s*(?:"[^"]*"|'[^']*')\s*\})/g;

export function stripSourceIds(): Plugin {
  let keep = false;
  return {
    name: 'figma-to-react:strip-source-ids',
    enforce: 'pre',
    apply: 'build',
    configResolved() {
      keep = process.env.KEEP_SOURCE_IDS === 'true';
    },
    transform(code, id) {
      const file = id.split('?')[0] ?? id;
      if (keep || !/\.[jt]sx$/.test(file) || !code.includes('data-source-id')) return null;
      return { code: code.replace(SOURCE_ID_ATTR, ''), map: null };
    },
  };
}
