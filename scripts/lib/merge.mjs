// Combines per-chunk extraction drafts into components.json and pages.json:
// deduplicates components by normalized name and design-tool variant naming,
// groups frames into pages, resolves navigation, applies the user's answers
// and lists what still needs a decision. Pure; no I/O.
import { pascalCase, slugify } from './figma.mjs';

const LEVELS = ['atom', 'molecule', 'organism', 'template'];
const FOLDER_WORDS = new Set(['components', 'component', 'atoms', 'atom', 'molecules', 'molecule', 'organisms', 'organism', 'templates', 'ui', 'elements', 'base', 'core', 'common', 'shared', 'library', 'lib', 'forms', 'navigation', 'layout', 'layouts', 'controls', 'inputs', 'buttons', 'cards']);
const MODIFIERS = new Set(['primary', 'secondary', 'tertiary', 'outline', 'outlined', 'filled', 'solid', 'ghost', 'text', 'link', 'plain', 'large', 'small', 'medium', 'lg', 'sm', 'md', 'xl', 'xs', 'xxl', 'default', 'active', 'inactive', 'disabled', 'hover', 'pressed', 'focused', 'focus', 'selected', 'dark', 'light', 'mobile', 'desktop', 'tablet', 'new', 'old', 'copy', 'alt', 'v1', 'v2', 'v3', 'with', 'without', 'icon', 'left', 'right', 'big', 'mini', 'compact', 'rounded', 'square']);
const PAGE_STATE_WORDS = { error: 'error', errors: 'error', invalid: 'error', validation: 'error', failed: 'error', failure: 'error', empty: 'empty', 'no-data': 'empty', loading: 'loading', skeleton: 'loading', loader: 'loading', modal: 'modal', dialog: 'modal', popup: 'modal', 'pop-up': 'modal', overlay: 'modal', success: 'variant', filled: 'variant', focused: 'variant', hover: 'variant', open: 'variant', expanded: 'variant', step: 'variant', active: 'variant', default: 'variant', alt: 'variant', copy: 'variant' };
const STATE_WORD_RE = new RegExp(`\\b(${Object.keys(PAGE_STATE_WORDS).join('|')})\\b(\\s*\\d+)?`, 'gi');

const uniq = (arr) => [...new Set(arr.filter((v) => v !== undefined && v !== null && v !== ''))];
const words = (name) => String(name).replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

function uniqueId(base, used) {
  let id = (base || 'item').slice(0, 96).replace(/-+$/, '');
  let n = 2;
  while (used.has(id)) id = `${base.slice(0, 92)}-${n++}`;
  used.add(id);
  return id;
}

export function camelCase(text, fallback) {
  const p = pascalCase(text);
  const out = p.startsWith('C') && !/^c/i.test(String(text).trim()) ? p.slice(1) : p;
  const camel = out.charAt(0).toLowerCase() + out.slice(1);
  return /^[a-z][A-Za-z0-9]{0,63}$/.test(camel) ? camel : fallback;
}

/** "Button, Size=Large" / "Components/Button/Primary" -> { name: "Button", variants: [...] } */
export function parseComponentName(raw) {
  const parts = String(raw).split(',').map((p) => p.trim()).filter(Boolean);
  const pairs = parts.filter((p) => /^[^=]+=[^=]+$/.test(p)).map((p) => p.split('=').map((s) => s.trim()).join('='));
  const baseText = parts.filter((p) => !/^[^=]+=[^=]+$/.test(p)).join(' ');
  let segments = baseText.split('/').map((s) => s.trim()).filter(Boolean);
  while (segments.length > 1 && FOLDER_WORDS.has(segments[0].toLowerCase())) segments = segments.slice(1);
  const base = segments[0] ?? '';
  const variants = [...pairs, ...segments.slice(1).map((s) => `Variant=${s}`)];
  const name = base ? pascalCase(base).slice(0, 64) : null;
  return { name, variants };
}

function nearKey(name) {
  const kept = words(name).filter((w) => !MODIFIERS.has(w) && !/^\d+$/.test(w));
  return kept.length ? kept.join('-') : null;
}

function mergeProps(target, props = []) {
  for (const p of props) {
    const existing = target.find((t) => t.name === p.name);
    if (!existing) {
      target.push({ ...p, ...(p.values ? { values: uniq(p.values) } : {}) });
      continue;
    }
    if (p.values) existing.values = uniq([...(existing.values ?? []), ...p.values]);
    existing.required = existing.required && p.required;
    if (existing.default === undefined && p.default !== undefined) existing.default = p.default;
  }
  return target;
}

function absorb(target, source) {
  if (LEVELS.indexOf(source.level) > LEVELS.indexOf(target.level)) target.level = source.level;
  if (!target.description && source.description) target.description = source.description;
  mergeProps(target.props, source.props);
  for (const key of ['variantProps', 'states', 'slots', 'usesNames', 'tokens', 'assetNames', 'variantsSeen', 'aliases', 'chunks', 'groups']) {
    target[key] = uniq([...(target[key] ?? []), ...(source[key] ?? [])]);
  }
  for (const r of source.sourceRefs) if (!target.sourceRefs.some((x) => x.ref === r.ref)) target.sourceRefs.push(r);
  if (source.notes && !target.notes?.includes(source.notes)) target.notes = [target.notes, source.notes].filter(Boolean).join(' ').slice(0, 1000);
}

function sanitizeRoute(hint) {
  if (!hint) return null;
  const r = String(hint).trim().toLowerCase().replace(/\s+/g, '-');
  if (r === '*') return '*';
  if (!r.startsWith('/')) return null;
  const clean = r.replace(/[^a-z0-9/._~:-]/g, '').replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1');
  return /^\/([A-Za-z0-9._~:-]+(\/[A-Za-z0-9._~:-]+)*)?$/.test(clean) ? clean : null;
}

function defaultRoute(id, name) {
  const w = words(name).join(' ');
  if (/^(home|landing|index|welcome|start|homepage)( page| screen)?$/.test(w)) return '/';
  if (/\b(404|not found|notfound|page not found)\b/.test(w)) return '*';
  return `/${id}`;
}

function guessAccess(name) {
  const w = words(name).join(' ');
  if (/\b(log ?in|sign ?in|signin|sign ?up|signup|register|registration|forgot|reset password|create account|verify|verification|otp)\b/.test(w)) {
    return { value: 'guest', confidence: 'high' };
  }
  if (/\b(dashboard|settings|profile|account|admin|billing|my )\b/.test(w)) return { value: 'protected', confidence: 'high' };
  if (/\b(home|landing|404|not found|about|pricing|contact|terms|privacy|faq|blog|help)\b/.test(w)) return { value: 'public', confidence: 'high' };
  return { value: 'public', confidence: 'low' };
}

function pageName(groupName) {
  const p = pascalCase(groupName).replace(/(Page|Screen)$/, '') || pascalCase(groupName);
  return p.slice(0, 64);
}

/**
 * @param {object} input
 *   plan       cache/plan.json
 *   drafts     [{ chunkId, draft }]
 *   answers    cache/answers.json (or {})
 *   screenshot (ref) => path relative to .figma-to-react/ or null
 */
export function mergeDrafts({ plan, drafts, answers = {}, screenshot = () => null }) {
  const chunkById = new Map(plan.chunks.map((c) => [c.id, c]));
  const questions = [];

  // ---------- pages: groups, and groups that are states of another page ----------
  const groupNames = new Map();
  for (const s of plan.screens) if (!groupNames.has(s.group)) groupNames.set(s.group, s.groupName ?? s.group);
  const baseSlugToGroup = new Map([...groupNames].map(([g, n]) => [slugify(n), g]));
  const stateOf = new Map(); // group -> { parent, kind, label }
  for (const [group, name] of groupNames) {
    const kinds = [...name.matchAll(STATE_WORD_RE)].map((m) => PAGE_STATE_WORDS[m[1].toLowerCase()]);
    if (!kinds.length) continue;
    const rest = slugify(name.replace(STATE_WORD_RE, ' ').replace(/[-–—/|_:]+/g, ' '));
    const parent = baseSlugToGroup.get(rest);
    if (!parent || parent === group) continue;
    const answer = answers.pageStates?.[group];
    const kind = kinds.find((k) => k !== 'variant') ?? 'variant';
    if (answer !== 'separate') stateOf.set(group, { parent, kind, label: name });
    if (!answer) {
      questions.push({
        id: `page-state-${group}`, kind: 'page-state', subject: group,
        question: `Is "${name}" a state of the "${groupNames.get(parent)}" page, or a separate page?`,
        options: [
          { value: 'state', label: `State of ${groupNames.get(parent)}` },
          { value: 'separate', label: 'Separate page' },
        ],
        default: 0,
      });
    }
  }
  const pageOfGroup = (g) => stateOf.get(g)?.parent ?? g;

  // ---------- components ----------
  const comps = new Map(); // key -> working component
  const assetsWork = new Map();
  for (const { chunkId, draft } of drafts) {
    const chunk = chunkById.get(chunkId);
    if (!chunk) continue;
    const group = chunk.group ? pageOfGroup(chunk.group) : null;
    for (const c of draft.components) {
      const parsed = parseComponentName(c.name);
      if (!parsed.name) continue;
      const key = parsed.name;
      const work = {
        name: parsed.name, level: c.level, description: c.description ?? '', props: [],
        variantProps: c.variantProps ?? [], states: c.states ?? [], slots: c.slots ?? [],
        usesNames: (c.uses ?? []).map((u) => parseComponentName(u).name).filter(Boolean),
        tokens: c.tokens ?? [], assetNames: (c.assets ?? []).map((a) => slugify(a)),
        variantsSeen: uniq([...parsed.variants, ...(c.variants ?? [])]),
        aliases: c.name !== parsed.name ? [c.name] : [],
        sourceRefs: c.ref ? [{ system: 'figma', ref: c.ref, label: c.name.slice(0, 200) }] : [],
        chunks: [chunkId], groups: group ? [group] : [], notes: c.notes,
      };
      mergeProps(work.props, c.props);
      if (comps.has(key)) absorb(comps.get(key), work);
      else comps.set(key, work);
    }
    for (const a of draft.assets) {
      const key = `${a.kind}:${slugify(a.name)}`;
      const existing = assetsWork.get(key);
      const refs = a.ref ? [{ system: 'figma', ref: a.ref }] : [];
      if (existing) {
        for (const r of refs) if (!existing.sourceRefs.some((x) => x.ref === r.ref)) existing.sourceRefs.push(r);
        existing.groups = uniq([...existing.groups, group]);
      } else {
        assetsWork.set(key, {
          name: a.name, kind: a.kind, format: a.format ?? 'unknown', width: a.width, height: a.height, alt: a.alt,
          sourceRefs: refs, groups: group ? [group] : [], slug: slugify(a.name),
        });
      }
    }
  }

  // Ids, then the user's merge decisions.
  const usedIds = new Set();
  const byId = new Map();
  for (const work of [...comps.values()].sort((a, b) => a.name.localeCompare(b.name))) {
    work.id = uniqueId(slugify(work.name, 'component'), usedIds);
    byId.set(work.id, work);
  }
  const aliasOf = new Map();
  for (const [target, sources] of Object.entries(answers.merges ?? {})) {
    let into = byId.get(target);
    const present = (sources ?? []).filter((s) => byId.has(s) && s !== target);
    if (!present.length) continue;
    if (!into) {
      into = byId.get(present.shift());
      byId.delete(into.id);
      aliasOf.set(into.id, target);
      into.aliases = uniq([...into.aliases, into.name]);
      into.variantsSeen = uniq([...into.variantsSeen, `Variant=${into.name}`]);
      into.id = target;
      into.name = pascalCase(target).slice(0, 64);
      byId.set(target, into);
    }
    for (const s of present) {
      const src = byId.get(s);
      src.aliases = uniq([...src.aliases, src.name]);
      src.variantsSeen = uniq([...src.variantsSeen, `Variant=${src.name}`]);
      absorb(into, src);
      byId.delete(s);
      aliasOf.set(s, target);
    }
  }
  const resolveId = (id) => aliasOf.get(id) ?? id;
  const idForName = new Map();
  for (const c of byId.values()) {
    idForName.set(c.name, c.id);
    for (const a of c.aliases) {
      const n = parseComponentName(a).name;
      if (n && !idForName.has(n)) idForName.set(n, c.id);
    }
  }
  for (const [name, work] of comps) if (!idForName.has(name)) idForName.set(name, resolveId(work.id));
  const componentIdFor = (rawName) => {
    const n = parseComponentName(rawName).name;
    return n ? idForName.get(n) ?? null : null;
  };

  // Near-duplicates still separate: ask.
  const keepSeparate = new Set(answers.keepSeparate ?? []);
  const nearGroups = new Map();
  for (const c of byId.values()) {
    const k = nearKey(c.name);
    if (!k) continue;
    nearGroups.set(k, [...(nearGroups.get(k) ?? []), c]);
  }
  for (const [k, list] of nearGroups) {
    if (list.length < 2) continue;
    const ids = list.map((c) => c.id).sort();
    if (keepSeparate.has(ids.join('|'))) continue;
    const target = byId.has(k) ? k : slugify(k);
    questions.push({
      id: `merge-${ids.join('-')}`.slice(0, 120), kind: 'merge-components', subject: ids,
      question: `These look like variants of one component: ${list.map((c) => c.name).join(', ')}. Merge them into ${pascalCase(target)} with a variant prop?`,
      options: [
        { value: { merges: { [target]: ids.filter((i) => i !== target) } }, label: `Merge into ${pascalCase(target)}` },
        { value: { keepSeparate: [ids.join('|')] }, label: 'Keep separate' },
      ],
      default: 0,
    });
  }

  // Assets.
  const assetIds = new Set();
  const assets = [...assetsWork.values()].sort((a, b) => a.name.localeCompare(b.name)).map((a) => {
    a.id = uniqueId(slugify(a.name, 'asset'), assetIds);
    return a;
  });
  const assetIdForSlug = new Map(assets.map((a) => [a.slug, a.id]));

  // ---------- pages ----------
  const draftsByGroup = new Map();
  for (const d of drafts) {
    const chunk = chunkById.get(d.chunkId);
    if (!chunk?.group || !d.draft.page) continue;
    const g = chunk.group;
    draftsByGroup.set(g, [...(draftsByGroup.get(g) ?? []), { ...d, chunk }]);
  }
  const chunkOrder = new Map(plan.chunks.map((c, i) => [c.id, i]));
  const pages = [];
  const usedRoutes = new Map();
  const pageIds = new Set();
  const allBreakpoints = ['mobile', 'tablet', 'desktop'];
  const missingBp = [];

  for (const [group, groupName] of groupNames) {
    if (stateOf.has(group)) continue;
    const memberGroups = [group, ...[...stateOf].filter(([, v]) => v.parent === group).map(([g]) => g)];
    const ownScreens = plan.screens.filter((s) => s.group === group);
    const primary = ownScreens.find((s) => s.primary) ?? ownScreens[0];
    const groupDrafts = memberGroups.flatMap((g) => draftsByGroup.get(g) ?? []).sort((a, b) => chunkOrder.get(a.chunkId) - chunkOrder.get(b.chunkId));
    const ownDrafts = groupDrafts.filter((d) => d.chunk.group === group);
    const primaryDrafts = ownDrafts.filter((d) => d.chunk.screenRef === primary.ref);
    const mainDrafts = primaryDrafts.length ? primaryDrafts : ownDrafts;
    const firstPage = mainDrafts[0]?.draft.page ?? {};
    const id = uniqueId(group, pageIds);

    const sectionIds = new Set();
    const sections = mainDrafts.flatMap((d) => d.draft.page.sections.map((s) => ({
      id: uniqueId(slugify(s.name, 'section'), sectionIds),
      name: s.name,
      ...(s.role ? { role: s.role } : {}),
      ...(s.ref ? { sourceRef: s.ref } : {}),
      ...(s.bbox ? { bbox: s.bbox } : {}),
      components: s.components.map(componentIdFor).filter(Boolean),
    })));

    const forms = [];
    const formIds = new Set();
    for (const d of groupDrafts) {
      for (const f of d.draft.page.forms ?? []) {
        const fid = slugify(f.name, 'form');
        let form = forms.find((x) => x.id === fid);
        if (!form) {
          form = { id: uniqueId(fid, formIds), ...(f.submitLabel ? { submitLabel: f.submitLabel } : {}), ...(f.action ? { action: f.action } : {}), fields: [] };
          forms.push(form);
        }
        f.fields.forEach((field, i) => {
          const name = camelCase(field.name || field.label, `field${i + 1}`);
          if (form.fields.some((x) => x.name === name)) return;
          form.fields.push({ name, label: field.label, type: field.type, required: field.required,
            ...(field.placeholder ? { placeholder: field.placeholder } : {}),
            ...(field.validation ? { validation: field.validation } : {}),
            ...(field.options ? { options: field.options } : {}),
            ...(field.helpText ? { helpText: field.helpText } : {}) });
        });
      }
    }

    const modals = [];
    const modalIds = new Set();
    for (const d of groupDrafts) for (const m of d.draft.page.modals ?? []) {
      if (modals.some((x) => x.name === m.name)) continue;
      modals.push({ id: uniqueId(slugify(m.name, 'modal'), modalIds), name: m.name, ...(m.trigger ? { trigger: m.trigger } : {}), ...(m.ref ? { sourceRef: m.ref } : {}) });
    }

    const states = { loading: { designed: false }, empty: { designed: false }, error: { designed: false } };
    for (const d of groupDrafts) for (const k of Object.keys(states)) if (d.draft.page.states?.[k]) states[k] = { designed: true };
    const sourceRefs = ownScreens.map((s) => ({ system: 'figma', ref: s.ref, label: s.name.slice(0, 200) }));
    const notes = [];
    for (const [g, info] of stateOf) {
      if (info.parent !== group) continue;
      const frames = plan.screens.filter((s) => s.group === g);
      for (const f of frames) sourceRefs.push({ system: 'figma', ref: f.ref, label: f.name.slice(0, 200) });
      if (['error', 'empty', 'loading'].includes(info.kind)) states[info.kind] = { designed: true, sourceRef: frames[0].ref, notes: `Designed in "${info.label}"` };
      else if (info.kind === 'modal' && !modals.some((m) => m.name === info.label)) modals.push({ id: uniqueId(slugify(info.label, 'modal'), modalIds), name: info.label, sourceRef: frames[0].ref });
      else notes.push(`Variant frame: "${info.label}".`);
    }

    const dataNeeds = [];
    for (const d of groupDrafts) for (const n of d.draft.page.dataNeeds ?? []) if (!dataNeeds.some((x) => x.name === n.name)) dataNeeds.push(n);

    const breakpoints = uniq(ownScreens.map((s) => s.breakpoint));
    const missingBreakpoints = allBreakpoints.filter((b) => !breakpoints.includes(b));
    if (missingBreakpoints.length) missingBp.push(`${groupName} (${missingBreakpoints.join(', ')})`);

    // Route and access.
    let route = answers.routes?.[id] ?? sanitizeRoute(firstPage.routeHint) ?? defaultRoute(id, groupName);
    if (usedRoutes.has(route)) {
      const other = usedRoutes.get(route);
      route = `/${id}`;
      if (!answers.routes?.[id]) {
        questions.push({ id: `route-${id}`, kind: 'route-conflict', subject: id,
          question: `"${groupName}" wanted the same route as "${other}". It now uses ${route}. Keep that?`,
          options: [{ value: route, label: `Use ${route}` }], default: 0 });
      }
    }
    usedRoutes.set(route, groupName);
    const draftAccess = mainDrafts.map((d) => d.draft.page.access).find((a) => a?.confidence === 'high') ?? mainDrafts.map((d) => d.draft.page.access).find(Boolean);
    const access = answers.access?.[id]
      ? { value: answers.access[id], confidence: 'high' }
      : draftAccess ?? guessAccess(groupName);
    if (access.confidence === 'low') {
      questions.push({
        id: `access-${id}`, kind: 'route-access', subject: id,
        question: `Who can open "${groupName}" (${route})?`,
        options: [
          { value: 'public', label: 'Everyone (public)' },
          { value: 'protected', label: 'Signed-in users (protected)' },
          { value: 'guest', label: 'Signed-out users only (guest)' },
        ],
        default: Math.max(0, ['public', 'protected', 'guest'].indexOf(access.value)),
      });
    }

    const pageComponents = uniq([
      ...sections.flatMap((s) => s.components),
      ...[...byId.values()].filter((c) => c.groups.some((g) => memberGroups.includes(g))).map((c) => c.id),
    ]);

    pages.push({
      id,
      name: pageName(groupName),
      route,
      access: access.value,
      accessConfidence: access.confidence,
      title: (firstPage.title || groupName).slice(0, 120),
      description: firstPage.description ?? '',
      frames: ownScreens.map((s) => ({
        breakpoint: s.breakpoint, theme: s.theme, width: s.width, height: s.height, screenshot: screenshot(s.ref), sourceRef: s.ref,
      })),
      sections, components: pageComponents, modals, forms, states, dataNeeds, missingBreakpoints, sourceRefs,
      ...(notes.length ? { notes: notes.join(' ').slice(0, 1000) } : {}),
      _groups: memberGroups,
      _drafts: groupDrafts,
    });
  }
  if (missingBp.length && !answers.missingBreakpoints) {
    questions.push({
      id: 'missing-breakpoints', kind: 'missing-breakpoints', subject: null,
      question: `Some pages have no frame for every breakpoint: ${missingBp.slice(0, 8).join('; ')}${missingBp.length > 8 ? '; ...' : ''}. How should those be built?`,
      options: [
        { value: 'derive', label: 'Derive responsive layouts' },
        { value: 'wait', label: 'Wait for designs' },
      ],
      default: 0,
    });
  }

  // ---------- navigation ----------
  const matchPage = (to) => {
    const t = String(to).trim();
    if (/^https?:\/\//i.test(t)) return { to: t, external: true };
    const route = sanitizeRoute(t);
    const byRoute = route && pages.find((p) => p.route === route);
    if (byRoute) return { to: byRoute.id };
    const s = slugify(t.replace(/\b(page|screen)\b/gi, ''));
    const hit = pages.find((p) => p.id === s || slugify(p.name) === s || slugify(p.title) === s || p._groups.includes(s));
    return hit ? { to: hit.id } : null;
  };
  const links = [];
  const menus = [];
  const menuIds = new Set();
  for (const page of pages) {
    for (const d of page._drafts) {
      for (const l of d.draft.page.links ?? []) {
        const key = `${page.id}|${slugify(l.trigger.label || l.to)}`;
        const answered = answers.navigation?.[key];
        if (answered === 'none') continue;
        const target = answered ? { to: answered } : matchPage(l.to);
        if (!target) {
          if (!questions.some((q) => q.id === `nav-${key}`)) {
            questions.push({
              id: `nav-${key}`, kind: 'navigation', subject: key,
              question: `On "${page.title}", where does "${l.trigger.label || l.to}" go? (The design says "${l.to}".)`,
              options: pages.filter((p) => p.id !== page.id).slice(0, 3).map((p) => ({ value: p.id, label: p.title })).concat([{ value: 'none', label: 'Nowhere yet' }]),
              default: Math.min(pages.length - 1, 3),
            });
          }
          continue;
        }
        if (links.some((x) => x.from === page.id && x.to === target.to && x.trigger.label === l.trigger.label)) continue;
        links.push({ from: page.id, to: target.to, trigger: l.trigger, confidence: answered ? 'high' : l.confidence ?? 'high' });
      }
      for (const m of d.draft.page.menus ?? []) {
        const mid = slugify(m.name, 'menu');
        let menu = menus.find((x) => x.id === mid);
        if (!menu) {
          menu = { id: uniqueId(mid, menuIds), name: m.name, ...(m.placement ? { placement: m.placement } : {}), items: m.items.map((it) => ({ label: it.label, to: matchPage(it.to)?.to ?? it.to })), pages: [] };
          menus.push(menu);
        }
        menu.pages = uniq([...menu.pages, page.id]);
      }
    }
  }

  // Draft questions the user has not answered.
  for (const { chunkId, draft } of drafts) {
    draft.openQuestions.forEach((q, i) => {
      const id = `agent-${chunkId}-${i + 1}`;
      if (answers.notes?.[id]) return;
      questions.push({ id, kind: 'agent', subject: chunkId, topic: q.topic, question: q.question,
        options: (q.options ?? []).map((o) => ({ value: o, label: o })), default: null });
    });
  }

  // ---------- final documents ----------
  const pageIdsByGroup = new Map(pages.flatMap((p) => p._groups.map((g) => [g, p.id])));
  const components = [...byId.values()].sort((a, b) => a.name.localeCompare(b.name)).map((c) => {
    const out = {
      id: c.id, name: c.name, level: c.level, description: c.description.slice(0, 1000), props: c.props,
      variantProps: c.variantProps, states: c.states,
      ...(c.slots.length ? { slots: c.slots } : {}),
      uses: uniq(c.usesNames.map((n) => idForName.get(n)).filter((u) => u && u !== c.id)),
      tokens: c.tokens,
      assets: uniq(c.assetNames.map((s) => assetIdForSlug.get(s)).filter(Boolean)),
      sourceRefs: c.sourceRefs,
      usedIn: uniq(c.groups.map((g) => pageIdsByGroup.get(g)).filter(Boolean)),
      ...(c.variantsSeen.length ? { variantsSeen: c.variantsSeen } : {}),
      ...(c.aliases.length ? { aliases: c.aliases } : {}),
      ...(c.notes ? { notes: c.notes } : {}),
    };
    return out;
  });
  const assetsOut = assets.map((a) => ({
    id: a.id, name: a.name, kind: a.kind, format: a.format,
    ...(a.width !== undefined ? { width: a.width } : {}),
    ...(a.height !== undefined ? { height: a.height } : {}),
    ...(a.alt !== undefined ? { alt: a.alt } : {}),
    sourceRefs: a.sourceRefs,
    usedBy: uniq([
      ...components.filter((c) => c.assets.includes(a.id)).map((c) => `component:${c.id}`),
      ...a.groups.map((g) => pageIdsByGroup.get(g)).filter(Boolean).map((p) => `page:${p}`),
    ]),
  }));

  const componentDeps = {};
  for (const c of byId.values()) {
    componentDeps[c.id] = uniq([
      ...c.chunks.map((ch) => `chunk:${ch}`),
      ...c.tokens.map((t) => `token:${t.replace(':', '/')}`),
      ...uniq(c.usesNames.map((n) => idForName.get(n)).filter((u) => u && u !== c.id)).map((u) => `component:${u}`),
    ]);
  }
  const pageDeps = {};
  const pagesOut = pages.map(({ _groups, _drafts, ...p }) => {
    pageDeps[p.id] = {
      route: p.route === '*' ? '/*' : p.route,
      dependsOn: uniq([
        ..._drafts.map((d) => `chunk:${d.chunkId}`),
        ...p.components.map((c) => `component:${c}`),
      ]),
    };
    return p;
  });

  return {
    components: { schemaVersion: 1, components, assets: assetsOut },
    pages: { schemaVersion: 1, pages: pagesOut, navigation: { links, menus } },
    questions,
    deps: { components: componentDeps, pages: pageDeps },
  };
}
