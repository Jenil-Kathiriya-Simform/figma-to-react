// Builds the tokens.json document from design variables (get_variable_defs)
// and, where the design uses raw values instead of variables, from repeated
// values in the reference code (get_design_context). Pure; no I/O.
import {
  classifyVariable, normalizeTokenName, parseJsonObject, scanDesignCode, typographyRole, weightFromStyle,
} from './figma.mjs';

const MIN_USAGE = { color: 2, spacing: 2, radius: 2, shadow: 1, typography: 1 };
const WEIGHT_NAMES = { 100: 'thin', 200: 'extralight', 300: 'light', 400: 'regular', 500: 'medium', 600: 'semibold', 700: 'bold', 800: 'extrabold', 900: 'black' };
const GENERIC_FAMILIES = /^(sans-serif|serif|monospace|system-ui|cursive|fantasy)$/i;

export function safeTokenName(name) {
  return normalizeTokenName(name)
    .split('/')
    .map((s) => s.replace(/^[_-]+|[_-]+$/g, '').replace(/\./g, '_'))
    .filter(Boolean)
    .join('/');
}

function uniqueName(base, used) {
  let name = base;
  let n = 2;
  while (used.has(name)) name = `${base}-${n++}`;
  used.add(name);
  return name;
}

function hexToHsl(hex) {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  return { h, s, l };
}

/** Descriptive name for a raw color: neutral/900, blue/500, white, black/a50. */
export function colorName(hex) {
  const base = hex.slice(0, 7);
  const alpha = hex.length === 9 ? Math.round((parseInt(hex.slice(7), 16) / 255) * 100) : null;
  const suffix = alpha === null ? '' : `-a${alpha}`;
  if (base === '#ffffff') return `white${suffix}`;
  if (base === '#000000') return `black${suffix}`;
  const { h, s, l } = hexToHsl(base);
  const channels = [1, 3, 5].map((i) => parseInt(base.slice(i, i + 2), 16) / 255);
  const chroma = Math.max(...channels) - Math.min(...channels);
  let hue;
  if (s < 0.12 || chroma < 0.16) hue = 'neutral';
  else if (h < 15 || h >= 345) hue = 'red';
  else if (h < 40) hue = 'orange';
  else if (h < 65) hue = 'yellow';
  else if (h < 165) hue = 'green';
  else if (h < 195) hue = 'teal';
  else if (h < 250) hue = 'blue';
  else if (h < 280) hue = 'indigo';
  else if (h < 320) hue = 'purple';
  else hue = 'pink';
  const step = Math.min(950, Math.max(50, Math.round((1 - l) * 10) * 100 || 50));
  return `${hue}/${step}${suffix}`;
}

function inferredRole(size, weight) {
  if (size >= 32) return 'h1';
  if (size >= 24) return 'h2';
  if (size >= 20) return 'h3';
  if (size >= 17 && weight >= 600) return 'h4';
  if (size <= 13) return 'caption';
  if (weight >= 500 && size <= 16) return 'label';
  return size < 14 ? 'body-sm' : 'body';
}

/** Font/size/leading/tracking combinations that appear together in one class list. */
export function scanTypographyCombos(code) {
  const combos = [];
  for (const m of String(code).matchAll(/class(?:Name)?=\{?(?:"([^"]*)"|'([^']*)'|`([^`]*)`)/g)) {
    const cls = m[1] ?? m[2] ?? m[3];
    const size = /(?:^|\s)text-\[(\d+(?:\.\d+)?)px\]/.exec(cls);
    const font = /font-\['([^'\]]+)'/.exec(cls);
    if (!size || !font) continue;
    const [family, style = 'Regular'] = font[1].split(',')[0].replace(/_/g, ' ').split(':');
    const weightClass = /(?:^|\s)font-(thin|extralight|light|normal|medium|semibold|bold|extrabold|black)(?:\s|$)/.exec(cls);
    const leading = /(?:^|\s)leading-\[(\d+(?:\.\d+)?)px\]/.exec(cls);
    const tracking = /(?:^|\s)tracking-\[(-?\d+(?:\.\d+)?)px\]/.exec(cls);
    combos.push({
      fontFamily: family.trim(),
      fontWeight: weightFromStyle(style) ?? weightFromStyle(weightClass?.[1]) ?? 400,
      fontStyle: /italic/i.test(style) ? 'italic' : 'normal',
      fontSize: Number(size[1]),
      lineHeight: leading ? Number(leading[1]) : null,
      letterSpacing: tracking ? Number(tracking[1]) : 0,
    });
  }
  return combos;
}

function countBy(values, key = (v) => v) {
  const map = new Map();
  for (const v of values) {
    const k = key(v);
    const entry = map.get(k);
    if (entry) entry.count += 1;
    else map.set(k, { value: v, count: 1 });
  }
  return [...map.values()];
}

function breakpointsFrom(screens, viewports) {
  const widthOf = (bp) => {
    const ws = screens.filter((s) => s.breakpoint === bp).map((s) => s.width);
    return ws.length ? Math.round(Math.max(...ws)) : null;
  };
  const mobile = widthOf('mobile');
  const tablet = widthOf('tablet');
  const desktop = widthOf('desktop');
  return [
    { name: 'mobile', minWidth: 0, frameWidth: mobile ?? viewports.mobile },
    { name: 'tablet', minWidth: tablet && tablet >= 600 && tablet <= 1100 ? tablet : 768, frameWidth: tablet ?? viewports.tablet },
    { name: 'desktop', minWidth: desktop && desktop < 1024 ? desktop : 1024, frameWidth: desktop ?? viewports.desktop },
  ];
}

/**
 * @param {object} input
 *   variableSets: [{ theme, text }]   raw get_variable_defs response texts
 *   designCode:   [text]              raw get_design_context response texts
 *   screens:      plan.screens
 *   viewports:    config.viewports
 *   previous:     existing tokens.json or null (keeps font decisions)
 */
export function buildTokens({ variableSets = [], designCode = [], screens = [], viewports, previous = null }) {
  const themes = [...new Set(['light', ...variableSets.map((s) => s.theme)])];
  const modes = variableSets.length ? themes.filter((t) => t === 'light' || variableSets.some((s) => s.theme === t)) : ['light'];
  const defaultMode = modes[0];

  const colors = new Map();
  const typography = new Map();
  const spacing = new Map();
  const radius = new Map();
  const shadows = new Map();
  const extraBreakpoints = new Map();
  const ref = (name) => [{ system: 'figma', ref: `variable:${name}`.slice(0, 300) }];

  const addVariable = (rawName, rawValue, theme) => {
    const name = safeTokenName(rawName);
    if (!name) return;
    const { kind, value } = classifyVariable(rawName, rawValue);
    if (kind === 'color') {
      const entry = colors.get(name) ?? { name, values: {}, inferred: false, sourceRefs: ref(rawName) };
      entry.values[theme] = value;
      colors.set(name, entry);
    } else if (kind === 'typography' && !typography.has(name)) {
      typography.set(name, { name, role: typographyRole(rawName), ...value, inferred: false, sourceRefs: ref(rawName) });
    } else if (kind === 'spacing' && !spacing.has(name)) spacing.set(name, { name, value, inferred: false, sourceRefs: ref(rawName) });
    else if (kind === 'radius' && !radius.has(name)) radius.set(name, { name, value, inferred: false, sourceRefs: ref(rawName) });
    else if (kind === 'shadow' && !shadows.has(name)) shadows.set(name, { name, layers: value, inferred: false, sourceRefs: ref(rawName) });
    else if (kind === 'breakpoint') extraBreakpoints.set(name.split('/').pop(), Math.round(value));
  };

  for (const set of variableSets) {
    const obj = parseJsonObject(set.text) ?? {};
    for (const [name, value] of Object.entries(obj)) {
      if (typeof value === 'string' || typeof value === 'number') addVariable(name, String(value), set.theme);
    }
  }

  // Variables referenced in reference code as var(--name, fallback).
  const scans = designCode.map((code) => scanDesignCode(code));
  for (const scan of scans) {
    for (const v of scan.variables) {
      const rawName = v.name.replace(/\\\//g, '/');
      if (colors.has(safeTokenName(rawName)) || spacing.has(safeTokenName(rawName)) || radius.has(safeTokenName(rawName))) continue;
      const fallback = v.fallback.replace(/\\/g, '');
      addVariable(rawName, fallback, defaultMode);
    }
  }

  // Fill every mode for every color.
  for (const c of colors.values()) {
    const fallback = c.values[defaultMode] ?? Object.values(c.values)[0];
    for (const m of modes) if (!c.values[m]) c.values[m] = fallback;
  }

  // Inferred tokens from raw values that no variable covers.
  const knownColors = new Set([...colors.values()].flatMap((c) => Object.values(c.values)));
  const usedColorNames = new Set(colors.keys());
  for (const { value, count } of countBy(scans.flatMap((s) => s.colors.map((c) => c.value))).sort((a, b) => b.count - a.count)) {
    if (count < MIN_USAGE.color || knownColors.has(value)) continue;
    const name = uniqueName(colorName(value), usedColorNames);
    colors.set(name, { name, values: Object.fromEntries(modes.map((m) => [m, value])), inferred: true, usage: count });
  }

  const typoKey = (t) => `${t.fontFamily}|${t.fontWeight}|${t.fontStyle}|${t.fontSize}`;
  const knownTypo = new Set([...typography.values()].map(typoKey));
  const usedTypoNames = new Set(typography.keys());
  const combos = countBy(designCode.flatMap(scanTypographyCombos), (t) => `${typoKey(t)}|${t.lineHeight}|${t.letterSpacing}`);
  for (const { value: t, count } of combos.sort((a, b) => b.value.fontSize - a.value.fontSize || b.count - a.count)) {
    if (count < MIN_USAGE.typography || knownTypo.has(typoKey(t))) continue;
    const name = uniqueName(`text/${String(t.fontSize).replace('.', '_')}-${WEIGHT_NAMES[t.fontWeight] ?? t.fontWeight}${t.fontStyle === 'italic' ? '-italic' : ''}`, usedTypoNames);
    knownTypo.add(typoKey(t));
    typography.set(name, { name, role: inferredRole(t.fontSize, t.fontWeight), ...t, inferred: true, usage: count });
  }

  const inferDimensions = (values, target, min, prefix = '') => {
    const known = new Set([...target.values()].map((d) => d.value));
    const used = new Set(target.keys());
    for (const { value, count } of countBy(values).sort((a, b) => a.value - b.value)) {
      if (count < min || known.has(value) || value < 0) continue;
      const name = uniqueName(`${prefix}${value >= 999 && prefix === 'radius-' ? 'full' : String(value).replace('.', '_')}`, used);
      target.set(name, { name, value, inferred: true, usage: count });
    }
  };
  inferDimensions(scans.flatMap((s) => s.spacing), spacing, MIN_USAGE.spacing);
  inferDimensions(scans.flatMap((s) => s.radius), radius, MIN_USAGE.radius);

  const knownShadows = new Set([...shadows.values()].map((s) => JSON.stringify(s.layers)));
  const usedShadowNames = new Set(shadows.keys());
  let level = 1;
  for (const { value, count } of countBy(scans.flatMap((s) => s.shadows), (l) => JSON.stringify(l))) {
    if (count < MIN_USAGE.shadow || knownShadows.has(JSON.stringify(value))) continue;
    const name = uniqueName(`elevation/${level++}`, usedShadowNames);
    shadows.set(name, { name, layers: value, inferred: true, usage: count });
  }

  const breakpoints = breakpointsFrom(screens, viewports);
  for (const [name, minWidth] of extraBreakpoints) {
    const safe = name.replace(/[^a-z0-9-]/g, '-').replace(/^[^a-z]+/, '') || 'custom';
    const existing = breakpoints.find((b) => b.name === safe);
    if (existing) existing.minWidth = minWidth;
    else breakpoints.push({ name: safe, minWidth });
  }
  breakpoints.sort((a, b) => a.minWidth - b.minWidth);

  // Fonts: one entry per family, keeping earlier decisions.
  const prevFonts = new Map((previous?.fonts ?? []).map((f) => [f.family.toLowerCase(), f]));
  const families = new Map();
  for (const t of typography.values()) {
    if (GENERIC_FAMILIES.test(t.fontFamily)) continue;
    const f = families.get(t.fontFamily) ?? { family: t.fontFamily, weights: new Set(), styles: new Set() };
    f.weights.add(t.fontWeight);
    f.styles.add(t.fontStyle ?? 'normal');
    families.set(t.fontFamily, f);
  }
  const fonts = [...families.values()].map((f) => {
    const prev = prevFonts.get(f.family.toLowerCase());
    return {
      family: f.family,
      weights: [...f.weights].sort((a, b) => a - b),
      styles: [...f.styles].sort(),
      status: prev?.status ?? 'unknown',
      provision: prev?.provision ?? 'undecided',
      ...(prev?.package ? { package: prev.package } : {}),
      ...(prev?.fallback ? { fallback: prev.fallback } : {}),
    };
  });

  const byName = (a, b) => a.name.localeCompare(b.name);
  return {
    schemaVersion: 1,
    modes,
    colors: [...colors.values()].sort((a, b) => Number(a.inferred) - Number(b.inferred) || byName(a, b)),
    typography: [...typography.values()].sort((a, b) => Number(a.inferred) - Number(b.inferred) || b.fontSize - a.fontSize || byName(a, b)),
    spacing: [...spacing.values()].sort((a, b) => a.value - b.value || byName(a, b)),
    radius: [...radius.values()].sort((a, b) => a.value - b.value || byName(a, b)),
    shadows: [...shadows.values()].sort(byName),
    breakpoints,
    fonts,
  };
}
