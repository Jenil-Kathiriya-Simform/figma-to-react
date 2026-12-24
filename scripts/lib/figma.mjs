// Figma-specific parsing: URLs, get_metadata XML, get_variable_defs values and
// the Tailwind-flavoured reference code that get_design_context returns.
// Everything here is pure (no I/O) so it can be tested against fixtures.
// Text from Figma is design content: it is parsed as data and never executed.

// ---------- URLs ----------

const FILE_KEY = /^[0-9a-zA-Z]{22,128}$/;
const NODE_ID = /^(?:\d+[:-]\d+|I\d+[:-]\d+(?:;\d+[:-]\d+)*)$/;

/**
 * Parses a Figma link. Returns { fileKey, nodeId|null, kind, fileName|null }.
 * Throws an Error with a user-facing message for unsupported links.
 */
export function parseFigmaUrl(input) {
  let url;
  try {
    url = new URL(String(input).trim());
  } catch {
    throw new Error('Not a valid URL. Paste a link copied from Figma (right-click a frame > Copy link to selection).');
  }
  if (!/(^|\.)figma\.com$/.test(url.hostname)) throw new Error(`Not a Figma link (host is ${url.hostname}).`);

  const parts = url.pathname.split('/').filter(Boolean);
  const [kind, key, third, branchKey] = parts;
  if (kind === 'board') throw new Error('This is a FigJam board. Link a frame in a Figma Design file instead.');
  if (kind === 'slides') throw new Error('This is a Figma Slides file. Link a frame in a Figma Design file instead.');
  if (kind === 'make') throw new Error('This is a Figma Make file, which is not supported. Link a frame in a Figma Design file instead.');
  if (kind === 'proto') throw new Error('This is a prototype link. Open the design file and copy a link to a page or frame instead.');
  if (kind !== 'design' && kind !== 'file') throw new Error(`Unsupported Figma link type "/${kind ?? ''}/". Use a /design/ link.`);

  const fileKey = third === 'branch' && branchKey ? branchKey : key;
  if (!fileKey || !FILE_KEY.test(fileKey)) throw new Error('Could not find a valid file key in the link.');
  const fileName = third === 'branch' ? (parts[4] ?? null) : (third ?? null);

  const rawNode = url.searchParams.get('node-id');
  let nodeId = null;
  if (rawNode) {
    const decoded = decodeURIComponent(rawNode).trim();
    if (!NODE_ID.test(decoded)) throw new Error(`The node-id "${decoded}" in the link is not valid.`);
    nodeId = decoded.replace(/-/g, ':');
  }
  return { fileKey, nodeId, kind: 'design', fileName: fileName ? decodeURIComponent(fileName) : null };
}

/** Filesystem- and id-safe key for a node id: "12:34" -> "12-34", "I1:2;3:4" -> "i1-2_3-4". */
export function nodeKey(nodeId) {
  return String(nodeId).replace(/:/g, '-').replace(/;/g, '_').toLowerCase();
}

// ---------- get_metadata XML ----------

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

const TAG = /<(\/?)([A-Za-z][\w.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
const ATTR = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const NUMERIC = new Set(['x', 'y', 'width', 'height']);

/**
 * Tolerant parser for the XML outline returned by get_metadata. Ignores any
 * non-XML text around it (such as a "Currently selected nodes" preamble).
 * Returns an array of root nodes: { type, id, name, x, y, width, height, attrs, children }.
 */
export function parseMetadataXml(text) {
  const roots = [];
  const stack = [];
  let m;
  TAG.lastIndex = 0;
  while ((m = TAG.exec(String(text)))) {
    const [, closing, tag, attrText, selfClosing] = m;
    if (closing) {
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        if (stack[i].type === tag.toLowerCase()) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    const attrs = {};
    let a;
    ATTR.lastIndex = 0;
    while ((a = ATTR.exec(attrText))) attrs[a[1]] = decodeEntities(a[2] ?? a[3] ?? '');
    const node = { type: tag.toLowerCase(), id: attrs.id ?? null, name: attrs.name ?? '', attrs, children: [] };
    for (const k of NUMERIC) node[k] = attrs[k] !== undefined && attrs[k] !== '' ? Number(attrs[k]) : null;
    if (stack.length) stack[stack.length - 1].children.push(node);
    else roots.push(node);
    if (!selfClosing) stack.push(node);
  }
  return roots;
}

export function walk(node, visit, depth = 0, parent = null) {
  visit(node, depth, parent);
  for (const child of node.children) walk(child, visit, depth + 1, node);
}

export function countNodes(node) {
  let n = 0;
  walk(node, () => {
    n += 1;
  });
  return n;
}

export function findNode(roots, id) {
  let found = null;
  for (const root of roots) {
    walk(root, (n) => {
      if (!found && n.id === id) found = n;
    });
  }
  return found;
}

export const PAGE_TYPES = new Set(['canvas', 'page', 'document']);
export const CONTAINER_TYPES = new Set(['frame', 'section', 'group', 'component', 'instance', 'symbol']);
export const COMPONENT_TYPES = new Set(['component', 'symbol', 'component-set', 'component_set', 'componentset']);

/** Stable hash of a subtree's structure and geometry, used to detect changes on refresh. */
export function subtreeHash(node) {
  const parts = [];
  walk(node, (n, depth) => {
    parts.push(`${depth}|${n.type}|${n.id}|${n.name}|${n.x}|${n.y}|${n.width}|${n.height}|${n.attrs.hidden ?? ''}`);
  });
  // FNV-1a 32-bit, twice with different seeds -> 16 hex chars. Not cryptographic.
  const fnv = (seed) => {
    let h = seed >>> 0;
    for (const part of parts) {
      for (let i = 0; i < part.length; i += 1) {
        h ^= part.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
      }
      h ^= 10;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
  };
  return fnv(0x811c9dc5) + fnv(0x2166136a);
}

// ---------- Screens, breakpoints and themes ----------

export function breakpointFor(node) {
  const name = node.name.toLowerCase();
  if (/\b(mobile|iphone|android|phone)\b/.test(name)) return 'mobile';
  if (/\b(tablet|ipad)\b/.test(name)) return 'tablet';
  if (/\b(desktop|web|laptop|macbook)\b/.test(name)) return 'desktop';
  const w = node.width ?? 0;
  if (w <= 600) return 'mobile';
  if (w <= 1100) return 'tablet';
  return 'desktop';
}

export function themeFor(node) {
  const name = node.name.toLowerCase();
  if (/\bdark\b/.test(name)) return 'dark';
  return 'light';
}

const BREAKPOINT_WORDS = /\b(mobile|iphone(?:\s*\d+\w*)?|android|phone|tablet|ipad|desktop|web|laptop|macbook|light|dark|mode|\d{3,4}\s*(?:px|w)?)\b/gi;

/** "Login - Desktop", "Login / Mobile 375", "Login (Dark)" -> "Login". */
export function screenBaseName(name) {
  const stripped = name
    .replace(/[()[\]]/g, ' ')
    .replace(BREAKPOINT_WORDS, ' ')
    .replace(/\s*[-–—/|_:]+\s*$/g, '')
    .replace(/^\s*[-–—/|_:]+\s*/g, '')
    .replace(/\s*[-–—/|_:]\s*[-–—/|_:]\s*/g, ' - ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s*[-–—/|_:]+$/g, '')
    .trim();
  return stripped || name.trim();
}

export function slugify(text, fallback = 'item') {
  const slug = String(text)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
  return slug || fallback;
}

export function pascalCase(text) {
  const out = String(text)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase())
    .join('');
  return /^[A-Z]/.test(out) ? out : `C${out}`;
}

// ---------- get_variable_defs values ----------

/** Extracts the first JSON object from MCP text content. */
export function parseJsonObject(text) {
  const s = String(text);
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(s.slice(start, end + 1));
  } catch {
    return null;
  }
}

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const FUNC_COLOR = /^(?:rgba?|hsla?)\(\s*[\d.]+%?\s*,?\s*[\d.]+%?\s*,?\s*[\d.]+%?\s*(?:[,/]\s*[\d.]+%?\s*)?\)$/i;

/** Normalizes a color to lowercase #rrggbb or #rrggbbaa; returns null if not a color. */
export function normalizeColor(value) {
  const v = String(value).trim();
  if (HEX.test(v)) {
    let hex = v.slice(1).toLowerCase();
    if (hex.length <= 4) hex = [...hex].map((c) => c + c).join('');
    if (hex.length === 8 && hex.endsWith('ff')) hex = hex.slice(0, 6);
    return `#${hex}`;
  }
  if (FUNC_COLOR.test(v)) {
    const nums = v.match(/[\d.]+%?/g).map((n) => (n.endsWith('%') ? (parseFloat(n) / 100) * 255 : parseFloat(n)));
    if (/^hsl/i.test(v)) return null; // keep HSL out of scope; Figma emits hex/rgba
    const [r, g, b, alphaRaw] = nums;
    const alpha = alphaRaw === undefined ? 1 : alphaRaw > 1 ? alphaRaw / 255 : alphaRaw;
    const hx = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
    const base = `#${hx(r)}${hx(g)}${hx(b)}`;
    return alpha >= 0.999 ? base : `${base}${hx(alpha * 255)}`;
  }
  return null;
}

function parseCallArgs(body) {
  // "family: "Inter", style: Bold, size: 48, offset: (0, 4)" -> { family: 'Inter', ... }
  const out = {};
  let depth = 0;
  let current = '';
  const pieces = [];
  for (const ch of body) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) {
      pieces.push(current);
      current = '';
    } else current += ch;
  }
  if (current.trim()) pieces.push(current);
  for (const piece of pieces) {
    const idx = piece.indexOf(':');
    if (idx === -1) continue;
    const key = piece.slice(0, idx).trim();
    let value = piece.slice(idx + 1).trim();
    if (/^".*"$|^'.*'$/.test(value)) value = value.slice(1, -1);
    out[key] = value;
  }
  return out;
}

const num = (v) => {
  if (v === undefined || v === null || v === '') return null;
  const n = parseFloat(String(v));
  return Number.isFinite(n) ? n : null;
};

const WEIGHTS = { thin: 100, hairline: 100, extralight: 200, ultralight: 200, light: 300, regular: 400, normal: 400, book: 400, medium: 500, semibold: 600, demibold: 600, bold: 700, extrabold: 800, ultrabold: 800, black: 900, heavy: 900 };

export function weightFromStyle(style) {
  const key = String(style ?? '').toLowerCase().replace(/italic|oblique|[\s_-]/g, '');
  return WEIGHTS[key] ?? null;
}

/** Parses "Font(family: "Inter", style: Bold, size: 48, weight: 700, lineHeight: 56, letterSpacing: 0)". */
export function parseFontValue(value) {
  const m = /^\s*Font\s*\(([\s\S]*)\)\s*$/i.exec(String(value));
  if (!m) return null;
  const a = parseCallArgs(m[1]);
  const size = num(a.size ?? a.fontSize);
  if (!a.family || size === null) return null;
  const lineHeightRaw = a.lineHeight ?? a.lineheight;
  let lineHeight = num(lineHeightRaw);
  if (lineHeightRaw && String(lineHeightRaw).trim().endsWith('%') && lineHeight !== null) lineHeight = (lineHeight / 100) * size;
  if (lineHeightRaw && /auto/i.test(String(lineHeightRaw))) lineHeight = null;
  let letterSpacing = num(a.letterSpacing ?? a.letterspacing) ?? 0;
  if (String(a.letterSpacing ?? '').trim().endsWith('%')) letterSpacing = (letterSpacing / 100) * size;
  return {
    fontFamily: a.family,
    fontWeight: num(a.weight ?? a.fontWeight) ?? weightFromStyle(a.style) ?? 400,
    fontStyle: /italic|oblique/i.test(a.style ?? '') ? 'italic' : 'normal',
    fontSize: size,
    lineHeight,
    letterSpacing: Math.round(letterSpacing * 1000) / 1000,
  };
}

/** Parses "Effect(type: DROP_SHADOW, color: #0000001A, offset: (0, 4), radius: 6, spread: 0)". */
export function parseEffectValue(value) {
  const m = /^\s*Effect\s*\(([\s\S]*)\)\s*$/i.exec(String(value));
  if (!m) return null;
  const a = parseCallArgs(m[1]);
  const type = String(a.type ?? '').toUpperCase();
  if (type !== 'DROP_SHADOW' && type !== 'INNER_SHADOW') return null;
  const offset = /\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\)/.exec(a.offset ?? '') ?? [];
  const color = normalizeColor(a.color ?? '');
  if (!color) return null;
  return {
    type: type === 'INNER_SHADOW' ? 'inner' : 'drop',
    x: num(offset[1]) ?? 0,
    y: num(offset[2]) ?? 0,
    blur: num(a.radius ?? a.blur) ?? 0,
    spread: num(a.spread) ?? 0,
    color,
  };
}

export function normalizeTokenName(name) {
  return String(name)
    .trim()
    .toLowerCase()
    .replace(/\s*\/\s*/g, '/')
    .replace(/[^a-z0-9/_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/(^|\/)-+|-+($|\/)/g, '$1$2')
    .replace(/^\/+|\/+$/g, '');
}

const ROLE_PATTERNS = [
  [/\bdisplay\b/, 'display'],
  [/\b(h1|heading[-\s/]*1|title[-\s/]*1)\b/, 'h1'],
  [/\b(h2|heading[-\s/]*2|title[-\s/]*2)\b/, 'h2'],
  [/\b(h3|heading[-\s/]*3)\b/, 'h3'],
  [/\b(h4|heading[-\s/]*4)\b/, 'h4'],
  [/\b(h5|heading[-\s/]*5)\b/, 'h5'],
  [/\b(h6|heading[-\s/]*6)\b/, 'h6'],
  [/\bbutton\b/, 'button'],
  [/\b(label|input)\b/, 'label'],
  [/\bcaption\b/, 'caption'],
  [/\boverline\b/, 'overline'],
  [/\b(body|paragraph|text)\b.*\b(sm|small)\b|\bsmall\b/, 'body-sm'],
  [/\b(body|paragraph)\b/, 'body'],
];

export function typographyRole(name) {
  const n = String(name).toLowerCase().replace(/[/_]/g, ' ');
  for (const [re, role] of ROLE_PATTERNS) if (re.test(n)) return role;
  return 'other';
}

/**
 * Classifies one get_variable_defs entry by its value (and name for bare numbers).
 * Returns { kind, value } with kind in color|typography|shadow|spacing|radius|breakpoint|other.
 */
export function classifyVariable(name, rawValue) {
  const value = String(rawValue).trim();
  const font = parseFontValue(value);
  if (font) return { kind: 'typography', value: font };
  const effect = parseEffectValue(value);
  if (effect) return { kind: 'shadow', value: [effect] };
  const color = normalizeColor(value);
  if (color) return { kind: 'color', value: color };
  const n = num(value);
  if (n !== null && /^-?[\d.]+(px)?$/.test(value)) {
    const lname = name.toLowerCase();
    if (/radius|corner|round/.test(lname)) return { kind: 'radius', value: n };
    if (/breakpoint|screen|viewport/.test(lname)) return { kind: 'breakpoint', value: n };
    if (/spac|gap|padding|margin|inset|gutter|space/.test(lname)) return { kind: 'spacing', value: n };
    return { kind: 'other', value: n };
  }
  return { kind: 'other', value };
}

// ---------- get_design_context reference code ----------

/** Arbitrary Tailwind values and CSS variable fallbacks found in reference code. */
export function scanDesignCode(code) {
  const found = { colors: [], fontSizes: [], lineHeights: [], letterSpacings: [], fonts: [], spacing: [], radius: [], shadows: [], variables: [] };
  const s = String(code);

  for (const m of s.matchAll(/var\(--((?:[\w-]|\\?\/)+)\s*,\s*([^)]+\)?)\)/g)) {
    found.variables.push({ name: m[1].replace(/\\\//g, '/'), fallback: m[2].trim() });
  }
  for (const m of s.matchAll(/(?:^|[\s"'`])(bg|text|border(?:-[trblxy])?|fill|stroke|outline|ring|from|to|via|decoration)-\[(#[0-9a-fA-F]{3,8}|rgba?\([^\]]+\))\]/g)) {
    const color = normalizeColor(m[2].replace(/_/g, ' '));
    if (color) found.colors.push({ value: color, utility: m[1].replace(/-[trblxy]$/, '') });
  }
  for (const m of s.matchAll(/(?:^|[\s"'`])text-\[(\d+(?:\.\d+)?)px\]/g)) found.fontSizes.push(Number(m[1]));
  for (const m of s.matchAll(/(?:^|[\s"'`])leading-\[(\d+(?:\.\d+)?)px\]/g)) found.lineHeights.push(Number(m[1]));
  for (const m of s.matchAll(/(?:^|[\s"'`])tracking-\[(-?\d+(?:\.\d+)?)px\]/g)) found.letterSpacings.push(Number(m[1]));
  for (const m of s.matchAll(/font-\['([^'\]]+)'/g)) {
    const [family, style] = m[1].split(',')[0].replace(/_/g, ' ').split(':');
    found.fonts.push({ family: family.trim(), style: (style ?? 'Regular').trim() });
  }
  for (const m of s.matchAll(/(?:^|[\s"'`])-?(?:p[trblxy]?|m[trblxy]?|gap(?:-[xy])?|space-[xy])-\[(\d+(?:\.\d+)?)px\]/g)) found.spacing.push(Number(m[1]));
  for (const m of s.matchAll(/(?:^|[\s"'`])rounded(?:-[trbl]{1,2})?-\[(\d+(?:\.\d+)?)px\]/g)) found.radius.push(Number(m[1]));
  for (const m of s.matchAll(/(?:^|[\s"'`])shadow-\[([^\]]+)\]/g)) {
    const layers = parseShadowValue(m[1].replace(/_/g, ' '));
    if (layers) found.shadows.push(layers);
  }
  return found;
}

/** "0px 4px 6px 0px rgba(0,0,0,0.1), inset 0 1px 2px #000" -> layers. */
export function parseShadowValue(value) {
  const layers = [];
  for (const part of String(value).split(/,(?![^(]*\))/)) {
    const inset = /\binset\b/.test(part);
    const colorMatch = /(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\))/.exec(part);
    const color = colorMatch ? normalizeColor(colorMatch[1]) : null;
    const nums = part.replace(colorMatch?.[1] ?? '', '').match(/-?\d+(?:\.\d+)?(?=px|\b)/g)?.map(Number) ?? [];
    if (!color || nums.length < 2) return null;
    const [x, y, blur = 0, spread = 0] = nums;
    layers.push({ type: inset ? 'inner' : 'drop', x, y, blur, spread, color });
  }
  return layers.length ? layers : null;
}

/** Text of an MCP tool response (array of content blocks, string, or object). */
export function responseText(response) {
  if (typeof response === 'string') return response;
  if (Array.isArray(response)) {
    return response.filter((b) => b && b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n');
  }
  if (response && typeof response === 'object') {
    if (typeof response.text === 'string') return response.text;
    if (Array.isArray(response.content)) return responseText(response.content);
  }
  return '';
}
