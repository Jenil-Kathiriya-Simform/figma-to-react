// Diffs state before and after a refresh and marks everything that depends on
// a changed token, component, chunk or page as outdated in progress.json.
// Pure; no I/O.

const TOKEN_GROUPS = [['colors', 'color'], ['typography', 'typography'], ['spacing', 'spacing'], ['radius', 'radius'], ['shadows', 'shadow']];
const REBUILT = new Set(['done', 'in_progress', 'failed', 'blocked']);

const stable = (v) => JSON.stringify(v, (k, val) => (val && typeof val === 'object' && !Array.isArray(val)
  ? Object.fromEntries(Object.keys(val).sort().map((key) => [key, val[key]]))
  : val));

function strip(obj, keys) {
  if (!obj) return obj;
  const out = { ...obj };
  for (const k of keys) delete out[k];
  return out;
}

function diffList(before = [], after = [], key, ignore = []) {
  const old = new Map(before.map((x) => [x[key], x]));
  const now = new Map(after.map((x) => [x[key], x]));
  const changed = [];
  const added = [];
  const removed = [];
  for (const [k, v] of now) {
    if (!old.has(k)) added.push(k);
    else if (stable(strip(old.get(k), ignore)) !== stable(strip(v, ignore))) changed.push(k);
  }
  for (const k of old.keys()) if (!now.has(k)) removed.push(k);
  return { changed, added, removed };
}

/** Changes between two sets of state documents, as dependency refs. */
export function diffState(before, after, planChanges = null) {
  const tokens = {};
  const refs = new Set();
  for (const [group, kind] of TOKEN_GROUPS) {
    const d = diffList(before.tokens?.[group], after.tokens?.[group], 'name', ['usage', 'sourceRefs']);
    tokens[kind] = d;
    for (const n of [...d.changed, ...d.removed]) refs.add(`token:${kind}/${n}`);
  }
  // Fields that do not change generated code are ignored.
  const components = diffList(before.components?.components, after.components?.components, 'id', ['usedIn', 'sourceRefs', 'notes']);
  for (const id of [...components.changed, ...components.removed]) refs.add(`component:${id}`);
  const stripFrames = (pages) => (pages ?? []).map((p) => ({ ...p, frames: p.frames.map((f) => strip(f, ['screenshot'])) }));
  const pages = diffList(stripFrames(before.pages?.pages), stripFrames(after.pages?.pages), 'id', ['sourceRefs', 'notes', 'accessConfidence']);
  for (const id of [...pages.changed, ...pages.removed]) refs.add(`page:${id}`);
  const navigationChanged = stable(before.pages?.navigation ?? null) !== stable(after.pages?.navigation ?? null);
  const chunks = planChanges ? { changed: planChanges.changed, removed: planChanges.removed } : { changed: [], removed: [] };
  for (const id of [...chunks.changed, ...chunks.removed]) refs.add(`chunk:${id}`);
  const modesChanged = stable(before.tokens?.modes ?? null) !== stable(after.tokens?.modes ?? null);
  const breakpointsChanged = stable(before.tokens?.breakpoints ?? null) !== stable(after.tokens?.breakpoints ?? null);
  return { tokens, components, pages, chunks, navigationChanged, modesChanged, breakpointsChanged, refs: [...refs].sort() };
}

/**
 * Marks items outdated when they, or anything they depend on (transitively),
 * changed. Only items that were built (or being built) are marked; pending
 * items will pick up the new data anyway. Returns { progress, outdated }.
 */
export function markOutdated(progress, refs, { now = new Date().toISOString(), tokensChanged = false } = {}) {
  const changed = new Set(refs);
  const items = {
    components: { ...progress.items.components },
    pages: { ...progress.items.pages },
  };
  const outdated = { components: [], pages: [] };
  let grew = true;
  while (grew) {
    grew = false;
    for (const [kind, prefix] of [['components', 'component'], ['pages', 'page']]) {
      for (const [id, item] of Object.entries(items[kind])) {
        if (!REBUILT.has(item.status)) continue;
        const self = `${prefix}:${id}`;
        const causes = [self, ...(item.dependsOn ?? [])].filter((r) => changed.has(r));
        if (!causes.length) continue;
        const next = {
          ...item,
          status: 'outdated',
          updatedAt: now,
          reason: `Changed in the design: ${causes.slice(0, 4).join(', ')}${causes.length > 4 ? ', ...' : ''}`.slice(0, 500),
        };
        if (kind === 'pages' && item.validation) next.validation = { ...item.validation, status: 'outdated' };
        items[kind][id] = next;
        outdated[kind].push(id);
        if (!changed.has(self)) {
          changed.add(self);
          grew = true;
        }
      }
    }
  }
  const steps = { ...progress.steps };
  const mark = (name) => {
    if (steps[name].status === 'done' || steps[name].status === 'in_progress') steps[name] = { ...steps[name], status: 'outdated', note: 'A refresh changed the design' };
  };
  if (tokensChanged) mark('tokens');
  if (outdated.components.length) mark('components');
  if (outdated.pages.length) {
    mark('pages');
    if (outdated.pages.some((id) => progress.items.pages[id]?.validation)) mark('validation');
  }
  return { progress: { ...progress, steps, items: { ...progress.items, ...items } }, outdated };
}
