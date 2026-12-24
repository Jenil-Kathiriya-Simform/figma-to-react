// Renders the extraction overview as one self-contained HTML page: no scripts,
// no external requests, every design-derived string escaped. Pure; no I/O.

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

const HEX = /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i;
const safeColor = (c) => (HEX.test(String(c)) ? c : 'transparent');
const safeFamily = (f) => String(f ?? '').replace(/[^A-Za-z0-9 _-]/g, '').slice(0, 80);
const safeNum = (n, max = 10000) => (Number.isFinite(Number(n)) ? Math.max(-max, Math.min(max, Number(n))) : 0);
const SHOT = /^screenshots\/[a-z0-9_-]+\.png$/;

function statusBadge(status) {
  const s = esc(status ?? 'pending');
  return `<span class="badge b-${s}">${s.replace('_', ' ')}</span>`;
}

function table(headers, rows) {
  if (!rows.length) return '<p class="muted">None.</p>';
  return `<table><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`)
    .join('')}</tbody></table>`;
}

const list = (items) => (items?.length ? items.map(esc).join(', ') : '<span class="muted">—</span>');

function tokensSection(tokens) {
  if (!tokens) return '<section><h2>Tokens</h2><p class="muted">Not extracted yet.</p></section>';
  const inferred = (t) => (t.inferred ? ' <span class="badge b-inferred">inferred</span>' : '');
  const colors = tokens.colors.map((c) => `<div class="swatch">${tokens.modes
    .map((m) => `<div class="chip" style="background:${safeColor(c.values[m])}" title="${esc(m)}"></div>`).join('')}
    <div><code>${esc(c.name)}</code>${inferred(c)}<br><span class="muted">${tokens.modes.map((m) => `${esc(m)} ${esc(c.values[m])}`).join(' · ')}</span></div></div>`).join('');
  const typography = tokens.typography.map((t) => `<div class="type"><div style="font-family:'${safeFamily(t.fontFamily)}',sans-serif;font-weight:${safeNum(t.fontWeight, 1000)};font-size:${Math.min(safeNum(t.fontSize, 200), 64)}px;line-height:${t.lineHeight ? `${safeNum(t.lineHeight, 300)}px` : 'normal'};font-style:${t.fontStyle === 'italic' ? 'italic' : 'normal'}">${esc(t.name)}</div>
    <span class="muted">${esc(t.role)} · ${esc(t.fontFamily)} ${esc(t.fontWeight)} · ${esc(t.fontSize)}/${esc(t.lineHeight ?? 'normal')} · ${esc(t.letterSpacing)}px</span>${inferred(t)}</div>`).join('');
  const dims = (items) => table(['Name', 'Value', ''], items.map((d) => [`<code>${esc(d.name)}</code>`, `${esc(d.value)}px`, `<div class="bar" style="width:${Math.min(safeNum(d.value), 400)}px"></div>${inferred(d)}`]));
  const radius = table(['Name', 'Value', ''], tokens.radius.map((d) => [`<code>${esc(d.name)}</code>`, `${esc(d.value)}px`, `<div class="rad" style="border-radius:${Math.min(safeNum(d.value), 40)}px"></div>${inferred(d)}`]));
  const shadows = table(['Name', 'Layers', ''], tokens.shadows.map((s) => {
    const css = s.layers.map((l) => `${l.type === 'inner' ? 'inset ' : ''}${safeNum(l.x)}px ${safeNum(l.y)}px ${safeNum(l.blur)}px ${safeNum(l.spread)}px ${safeColor(l.color)}`).join(', ');
    return [`<code>${esc(s.name)}</code>`, esc(css), `<div class="shadow" style="box-shadow:${css}"></div>${inferred(s)}`];
  }));
  const fonts = table(['Family', 'Weights', 'Status', 'Provision', 'Package'], tokens.fonts.map((f) => [esc(f.family), list(f.weights.map(String)), statusBadge(f.status), esc(f.provision), f.package ? `<code>${esc(f.package)}</code>` : '—']));
  return `<section id="tokens"><h2>Tokens</h2>
    <p class="muted">Modes: ${list(tokens.modes)} · Breakpoints: ${list(tokens.breakpoints.map((b) => `${b.name} ≥${b.minWidth}px`))}</p>
    <h3>Colors (${tokens.colors.length})</h3><div class="grid">${colors || '<p class="muted">None.</p>'}</div>
    <h3>Typography (${tokens.typography.length})</h3>${typography || '<p class="muted">None.</p>'}
    <h3>Spacing (${tokens.spacing.length})</h3>${dims(tokens.spacing)}
    <h3>Radius (${tokens.radius.length})</h3>${radius}
    <h3>Shadows (${tokens.shadows.length})</h3>${shadows}
    <h3>Fonts</h3>${fonts}</section>`;
}

function componentsSection(components, progress) {
  if (!components) return '<section><h2>Components</h2><p class="muted">Not extracted yet.</p></section>';
  const rows = components.components.map((c) => [
    `<strong>${esc(c.name)}</strong><br><span class="muted">${esc(c.description.slice(0, 300))}</span>`,
    esc(c.level),
    list(c.props.map((p) => `${p.name}${p.required ? '' : '?'}: ${p.type === 'enum' ? (p.values ?? []).join('|') : p.type}`)),
    list(c.states),
    list(c.uses),
    list(c.usedIn),
    statusBadge(progress?.items.components[c.id]?.status),
  ]);
  const assets = table(['Asset', 'Kind', 'Format', 'Used by'], components.assets.map((a) => [esc(a.name), esc(a.kind), esc(a.format), list(a.usedBy)]));
  return `<section id="components"><h2>Components (${components.components.length})</h2>
    ${table(['Component', 'Level', 'Props', 'States', 'Uses', 'Used in', 'Build'], rows)}
    <h3>Assets (${components.assets.length})</h3>${assets}</section>`;
}

function pagesSection(pages, progress) {
  if (!pages) return '<section><h2>Pages</h2><p class="muted">Not extracted yet.</p></section>';
  const cards = pages.pages.map((p) => {
    const item = progress?.items.pages[p.id];
    const shots = p.frames.map((f) => {
      const img = f.screenshot && SHOT.test(f.screenshot) ? `<img src="../${esc(f.screenshot)}" alt="${esc(`${p.title} ${f.breakpoint}`)}" loading="lazy">` : '<div class="noshot">no screenshot</div>';
      return `<figure>${img}<figcaption>${esc(f.breakpoint)}${f.theme && f.theme !== 'light' ? ` / ${esc(f.theme)}` : ''} · ${esc(f.width)}×${esc(f.height)}</figcaption></figure>`;
    }).join('');
    const forms = p.forms.map((f) => `<li><strong>${esc(f.id)}</strong>: ${list(f.fields.map((x) => `${x.name} (${x.type}${x.required ? ', required' : ''})`))}</li>`).join('');
    const states = Object.entries(p.states).map(([k, v]) => `${esc(k)}: ${v.designed ? 'designed' : '<span class="muted">not designed</span>'}`).join(' · ');
    return `<article class="card"><h3>${esc(p.title)} <code>${esc(p.route)}</code> <span class="badge b-${esc(p.access)}">${esc(p.access)}</span> ${statusBadge(item?.status)}</h3>
      <div class="shots">${shots}</div>
      <p><strong>Sections:</strong> ${list(p.sections.map((s) => s.name))}</p>
      <p><strong>Components:</strong> ${list(p.components)}</p>
      ${forms ? `<p><strong>Forms:</strong></p><ul>${forms}</ul>` : ''}
      ${p.modals.length ? `<p><strong>Modals:</strong> ${list(p.modals.map((m) => m.name))}</p>` : ''}
      <p><strong>States:</strong> ${states}</p>
      ${p.dataNeeds.length ? `<p><strong>Data:</strong> ${list(p.dataNeeds.map((d) => `${d.name} (${d.kind})`))}</p>` : ''}
      ${p.missingBreakpoints.length ? `<p class="warn">Missing breakpoints: ${list(p.missingBreakpoints)}</p>` : ''}
      ${item?.validation?.score !== undefined ? `<p><strong>Validation:</strong> ${esc(item.validation.score)} (${esc(item.validation.verdict ?? '')})</p>` : ''}
      ${p.notes ? `<p class="muted">${esc(p.notes)}</p>` : ''}</article>`;
  }).join('');
  const titles = new Map(pages.pages.map((p) => [p.id, p.title]));
  const links = table(['From', 'Trigger', 'To'], pages.navigation.links.map((l) => [esc(titles.get(l.from) ?? l.from), `${esc(l.trigger.kind)}: ${esc(l.trigger.label)}`, esc(titles.get(l.to) ?? l.to)]));
  const menus = table(['Menu', 'Placement', 'Items', 'On pages'], pages.navigation.menus.map((m) => [esc(m.name), esc(m.placement ?? ''), list(m.items.map((i) => `${i.label} → ${titles.get(i.to) ?? i.to}`)), list(m.pages.map((id) => titles.get(id) ?? id))]));
  return `<section id="pages"><h2>Pages (${pages.pages.length})</h2>${cards || '<p class="muted">None.</p>'}</section>
    <section id="navigation"><h2>Navigation</h2>${links}<h3>Menus</h3>${menus}</section>`;
}

export function renderOverview({ config, tokens, components, pages, progress, questions, generatedAt = new Date().toISOString() }) {
  const src = config?.source;
  const srcLink = src?.url && /^https:\/\/([a-z0-9-]+\.)*figma\.com\//.test(src.url)
    ? `<a href="${esc(src.url)}" rel="noreferrer noopener">${esc(src.fileName ?? src.fileRef)}</a>` : esc(src?.fileRef ?? 'not extracted');
  const steps = progress ? Object.entries(progress.steps).map(([k, v]) => `<li>${esc(k)} ${statusBadge(v.status)}${v.note ? ` <span class="muted">${esc(v.note)}</span>` : ''}</li>`).join('') : '';
  const calls = progress?.extraction.calls;
  const qs = questions?.length
    ? `<section id="questions"><h2>Open questions (${questions.length})</h2><ul>${questions.map((q) => `<li>${esc(q.question)}<br><span class="muted">${esc(q.options.map((o) => o.label).join(' / '))}</span></li>`).join('')}</ul><p class="muted">Answer them by running the extract command again.</p></section>`
    : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file: data:; style-src 'unsafe-inline'">
<meta name="referrer" content="no-referrer">
<title>${esc(config?.project.name ?? 'App')} · design overview</title>
<style>
:root{color-scheme:light dark;--bg:#fff;--fg:#1a1a1a;--muted:#6b6b6b;--line:#e3e3e3;--card:#fafafa}
@media (prefers-color-scheme:dark){:root{--bg:#141414;--fg:#ececec;--muted:#9a9a9a;--line:#2e2e2e;--card:#1c1c1c}}
*{box-sizing:border-box}body{margin:0;font:14px/1.5 system-ui,sans-serif;background:var(--bg);color:var(--fg)}
header,main{max-width:1200px;margin:0 auto;padding:16px 24px}header{border-bottom:1px solid var(--line)}
nav a{margin-right:12px}h1{font-size:22px;margin:0 0 4px}h2{margin-top:32px;border-bottom:1px solid var(--line);padding-bottom:4px}
.muted{color:var(--muted)}.warn{color:#b45309}code{font-size:12px}
table{border-collapse:collapse;width:100%;margin:8px 0}th,td{border-bottom:1px solid var(--line);padding:6px 8px;text-align:left;vertical-align:top}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px}
.swatch{display:flex;gap:8px;align-items:center}.chip{width:28px;height:28px;border-radius:6px;border:1px solid var(--line);flex:none}
.type{margin:10px 0}.bar{height:8px;background:#6366f1;border-radius:4px;display:inline-block}
.rad{width:40px;height:40px;border:2px solid #6366f1;display:inline-block}.shadow{width:60px;height:36px;background:var(--card);border-radius:6px;display:inline-block}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px 16px;margin:12px 0}
.shots{display:flex;gap:12px;overflow-x:auto}figure{margin:0}figure img{max-height:260px;max-width:360px;border:1px solid var(--line);border-radius:6px;display:block}
.noshot{width:160px;height:120px;border:1px dashed var(--line);display:flex;align-items:center;justify-content:center;color:var(--muted)}
figcaption{font-size:12px;color:var(--muted)}
.badge{display:inline-block;font-size:11px;padding:1px 6px;border-radius:999px;border:1px solid var(--line);vertical-align:middle}
.b-done,.b-linked,.b-public{background:#dcfce7;color:#166534}.b-outdated,.b-failed,.b-missing{background:#fee2e2;color:#991b1b}
.b-in_progress,.b-guest,.b-inferred{background:#fef9c3;color:#854d0e}.b-protected{background:#e0e7ff;color:#3730a3}
</style>
</head>
<body>
<header>
<h1>${esc(config?.project.name ?? 'App')} · design overview</h1>
<p class="muted">Source: ${srcLink}${src?.rootRef ? ` · node ${esc(src.rootRef)}` : ''} · generated ${esc(generatedAt)}${calls ? ` · ${esc(calls.total)} design calls` : ''}</p>
<nav><a href="#tokens">Tokens</a><a href="#components">Components</a><a href="#pages">Pages</a><a href="#navigation">Navigation</a>${qs ? '<a href="#questions">Questions</a>' : ''}</nav>
</header>
<main>
<section><h2>Progress</h2><ul>${steps}</ul></section>
${qs}
${tokensSection(tokens)}
${componentsSection(components, progress)}
${pagesSection(pages, progress)}
<p class="muted">Names and text on this page come from the design file and are shown as data.</p>
</main>
</body>
</html>
`;
}
