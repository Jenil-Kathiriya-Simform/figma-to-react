// Turns a get_metadata outline into an extraction plan: which nodes are screens,
// how screens group into pages across breakpoints and themes, which nodes are
// component libraries, how big screens split into chunks, and how many
// design-source calls the extraction will take. Pure; no I/O.
import {
  COMPONENT_TYPES, PAGE_TYPES, breakpointFor, countNodes, findNode, parseMetadataXml,
  screenBaseName, slugify, subtreeHash, themeFor,
} from './figma.mjs';

export const DEFAULT_THRESHOLDS = { maxNodes: 400, maxHeight: 3000, minSectionNodes: 5 };
const MIN_SCREEN = 240;
const BREAKPOINT_RANK = { desktop: 3, tablet: 2, mobile: 1 };

const isHidden = (n) => n.attrs.hidden === 'true' || n.attrs.visible === 'false';
const isScreenSized = (n) => (n.width ?? 0) >= MIN_SCREEN && (n.height ?? 0) >= MIN_SCREEN;
const FRAME_LIKE = new Set(['frame', 'instance', 'group', 'component']);

function uniqueId(base, used) {
  let id = base.slice(0, 96).replace(/-+$/, '') || 'chunk';
  let n = 2;
  while (used.has(id)) id = `${base.slice(0, 92)}-${n++}`;
  used.add(id);
  return id;
}

/** Finds screens and component libraries under the root. */
export function classify(root) {
  const screens = [];
  const libraries = [];
  const visit = (node, top) => {
    if (isHidden(node)) return;
    if (COMPONENT_TYPES.has(node.type) && node.type !== 'component') return libraries.push(node);
    if (node.type === 'component' && !top) return libraries.push(node);
    if (PAGE_TYPES.has(node.type) || node.type === 'section') return node.children.forEach((c) => visit(c, false));
    if (FRAME_LIKE.has(node.type) && isScreenSized(node)) return screens.push(node);
    if (node.type === 'group') node.children.forEach((c) => visit(c, false));
  };
  if (FRAME_LIKE.has(root.type) && !PAGE_TYPES.has(root.type)) {
    if (root.type === 'component') libraries.push(root);
    else screens.push(root);
  } else {
    visit(root, true);
  }
  return { screens, libraries };
}

function splitScreen(node, thresholds, uncovered, screenRef) {
  const fits = countNodes(node) <= thresholds.maxNodes && (node.height ?? 0) <= thresholds.maxHeight;
  if (fits) return [node];
  const visible = node.children.filter((c) => !isHidden(c));
  const big = visible.filter((c) => countNodes(c) >= thresholds.minSectionNodes);
  if (!big.length) return [node];
  for (const c of visible) if (!big.includes(c)) uncovered.push({ ref: c.id ?? '', name: c.name, screenRef });
  return big.flatMap((c) => splitScreen(c, thresholds, uncovered, screenRef));
}

/**
 * @param {string} metadataText get_metadata response text
 * @param {object} opts { rootRef, fileRef, mode, thresholds, isCached(tool, ref), now, previous }
 */
export function buildPlan(metadataText, opts) {
  const { rootRef, fileRef, mode = 'full', now = new Date(), previous = null } = opts;
  const thresholds = { ...DEFAULT_THRESHOLDS, ...(opts.thresholds ?? {}) };
  const isCached = opts.isCached ?? (() => false);

  const roots = parseMetadataXml(metadataText);
  if (!roots.length) throw new Error('The saved get_metadata response contains no nodes.');
  let root = rootRef ? findNode(roots, rootRef) : null;
  if (!root) root = roots.length === 1 ? roots[0] : { type: 'canvas', id: rootRef ?? 'root', name: '', attrs: {}, children: roots, width: null, height: null };

  const { screens: screenNodes, libraries: libNodes } = classify(root);

  // Group frames into pages by base name; a second frame with the same
  // breakpoint and theme becomes its own group (merge asks about it).
  const groups = new Map();
  const screens = [];
  for (const node of screenNodes) {
    const baseName = screenBaseName(node.name);
    const breakpoint = breakpointFor(node);
    const theme = themeFor(node);
    let gid = slugify(baseName, 'screen');
    let groupName = baseName;
    let n = 2;
    while (groups.get(gid)?.has(`${breakpoint}/${theme}`)) {
      gid = `${slugify(baseName, 'screen')}-${n}`;
      groupName = `${baseName} ${n}`;
      n += 1;
    }
    if (!groups.has(gid)) groups.set(gid, new Set());
    groups.get(gid).add(`${breakpoint}/${theme}`);
    screens.push({
      ref: node.id, name: node.name, group: gid, groupName, breakpoint, theme,
      width: node.width ?? 0, height: node.height ?? 0, nodeCount: countNodes(node), hash: subtreeHash(node), primary: false, node,
    });
  }
  for (const gid of groups.keys()) {
    const members = screens.filter((s) => s.group === gid);
    members.sort((a, b) => (a.theme === 'light' ? 0 : 1) - (b.theme === 'light' ? 0 : 1)
      || (BREAKPOINT_RANK[b.breakpoint] ?? 0) - (BREAKPOINT_RANK[a.breakpoint] ?? 0) || b.width - a.width);
    members[0].primary = true;
  }

  const used = new Set();
  const chunks = [];
  const uncovered = [];
  const chunkScreens = (m) => screens.filter((s) => m === 'full' || s.primary);
  const buildChunks = (m, sink, uncoveredSink, ids) => {
    for (const s of chunkScreens(m)) {
      const baseId = `${s.group}-${s.breakpoint}${s.theme === 'light' ? '' : `-${s.theme}`}`;
      const parts = splitScreen(s.node, thresholds, uncoveredSink, s.ref);
      if (parts.length === 1 && parts[0] === s.node) {
        sink.push({ id: uniqueId(baseId, ids), kind: 'screen', ref: s.ref, screenRef: s.ref, group: s.group, name: s.name, nodeCount: s.nodeCount, height: s.height, hash: s.hash, calls: { designContext: 1 } });
      } else {
        for (const p of parts) {
          sink.push({ id: uniqueId(`${baseId}-${slugify(p.name, 'section')}`, ids), kind: 'section', ref: p.id, screenRef: s.ref, group: s.group, name: p.name, nodeCount: countNodes(p), height: p.height, hash: subtreeHash(p), calls: { designContext: 1 } });
        }
      }
    }
    for (const lib of libNodes) {
      sink.push({ id: uniqueId(`lib-${slugify(lib.name, 'library')}`, ids), kind: 'library', ref: lib.id, name: lib.name, nodeCount: countNodes(lib), height: lib.height, hash: subtreeHash(lib), calls: { designContext: 1 } });
    }
  };
  buildChunks(mode, chunks, uncovered, used);

  const variableSources = [];
  const lightScreen = screens.find((s) => s.theme === 'light');
  const rootUsable = root.id && !PAGE_TYPES.has(root.type);
  if (rootUsable) variableSources.push({ ref: root.id, theme: lightScreen || !screens.length ? 'light' : screens[0].theme });
  else if (lightScreen) variableSources.push({ ref: lightScreen.ref, theme: 'light' });
  else if (libNodes[0]) variableSources.push({ ref: libNodes[0].id, theme: 'light' });
  for (const theme of [...new Set(screens.map((s) => s.theme))]) {
    if (variableSources.some((v) => v.theme === theme)) continue;
    variableSources.push({ ref: screens.find((s) => s.theme === theme).ref, theme });
  }

  const estimateFor = (chunkList) => {
    const byTool = { metadata: 1, variables: variableSources.length, designContext: chunkList.length, screenshot: screens.length };
    const cached =
      (isCached('get_metadata', root.id) ? 1 : 0) +
      variableSources.filter((v) => isCached('get_variable_defs', v.ref)).length +
      chunkList.filter((c) => isCached('get_design_context', c.ref)).length +
      screens.filter((s) => isCached('get_screenshot', s.ref)).length;
    const total = byTool.metadata + byTool.variables + byTool.designContext + byTool.screenshot;
    return { byTool, total, cached, remaining: total - cached };
  };
  const main = estimateFor(chunks);
  const altMode = mode === 'full' ? 'lean' : 'full';
  const altChunks = [];
  buildChunks(altMode, altChunks, [], new Set());
  const alt = estimateFor(altChunks);

  const plan = {
    schemaVersion: 1,
    createdAt: previous?.createdAt ?? now.toISOString(),
    ...(previous ? { refreshedAt: now.toISOString() } : {}),
    system: 'figma',
    fileRef,
    root: { ref: root.id ?? rootRef ?? 'root', name: root.name, type: root.type, nodeCount: countNodes(root), hash: subtreeHash(root) },
    mode,
    thresholds,
    screens: screens.map(({ node, ...s }) => s),
    libraries: libNodes.map((l) => ({ ref: l.id, name: l.name, type: l.type, nodeCount: countNodes(l), hash: subtreeHash(l) })),
    chunks,
    variableSources,
    uncovered,
    estimate: { ...main, alternative: { mode: altMode, total: alt.total, remaining: alt.remaining } },
  };
  if (previous) plan.changes = diffChunks(previous.chunks ?? [], chunks);
  return plan;
}

export function diffChunks(before, after) {
  const old = new Map(before.map((c) => [c.id, c]));
  const changes = { changed: [], added: [], removed: [], unchanged: [] };
  for (const c of after) {
    const prev = old.get(c.id);
    if (!prev) changes.added.push(c.id);
    else if (prev.hash !== c.hash || prev.ref !== c.ref) changes.changed.push(c.id);
    else changes.unchanged.push(c.id);
  }
  const now = new Set(after.map((c) => c.id));
  for (const c of before) if (!now.has(c.id)) changes.removed.push(c.id);
  return changes;
}
