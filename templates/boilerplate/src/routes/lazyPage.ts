import { lazy, type ComponentType } from 'react';

/** Code-split a page whose module uses a named export: lazyPage(() => import('...'), 'HomePage'). */
export function lazyPage<M extends Record<K, ComponentType>, K extends keyof M & string>(
  loader: () => Promise<M>,
  exportName: K,
) {
  return lazy(async () => ({ default: (await loader())[exportName] }));
}
