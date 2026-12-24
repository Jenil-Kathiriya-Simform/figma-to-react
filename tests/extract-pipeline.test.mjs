import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { FILE_KEY, SESSION, capture, fixture, runScript, setupApp, startSession } from './helpers.mjs';

const URL = `https://www.figma.com/design/${FILE_KEY}/Acme-App?node-id=0-1&t=sharetoken`;
const state = (dir, name) => JSON.parse(fs.readFileSync(path.join(dir, '.figma-to-react', `${name}.json`), 'utf8'));
const cacheFile = (dir, name) => path.join(dir, '.figma-to-react', 'cache', name);
const ok = (res) => {
  assert.equal(res.code, 0, JSON.stringify(res.json, null, 2));
  return res.json;
};

function writeDraft(dir, chunk, draft = JSON.parse(fixture(`draft-${chunk}.json`))) {
  const file = path.join(dir, '.figma-to-react', 'cache', 'drafts', `${chunk}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(draft));
  return runScript('extract/draft.mjs', ['commit', '--dir', dir, '--chunk', chunk]);
}

/** Runs the extract pipeline the way the skill does, with fixtures in place of Figma. */
function extract(t) {
  const dir = setupApp(t);
  assert.equal(ok(runScript('extract/preflight.mjs', ['--dir', dir, '--url', URL])).status, 'new');
  ok(startSession(dir));
  capture(dir, 'get_metadata', '0:1', fixture('metadata-page.xml'));
  const plan = ok(runScript('extract/plan.mjs', ['--dir', dir, '--root', '0:1', '--file-key', FILE_KEY]));
  capture(dir, 'get_variable_defs', '12:345', fixture('variable-defs-light.txt'));
  capture(dir, 'get_variable_defs', '20:100', fixture('variable-defs-dark.txt'));
  capture(dir, 'get_design_context', '12:345', fixture('design-context-login.txt'));
  capture(dir, 'get_design_context', '20:1', fixture('design-context-novars.txt'));
  for (const chunk of ['login-desktop', 'login-error-desktop', 'dashboard-desktop', 'lib-button']) ok(writeDraft(dir, chunk));
  return { dir, plan };
}

test('extract pipeline: plan, drafts, tokens, merge, finish and overview from fixtures', (t) => {
  const { dir, plan } = extract(t);
  assert.equal(plan.estimate.cached, 1, 'the metadata call is already cached');
  assert.equal(plan.chunks, 8);

  // Resuming: context points at cached responses instead of a new call.
  const ctx = ok(runScript('extract/draft.mjs', ['context', '--dir', dir, '--chunk', 'login-desktop']));
  assert.equal(ctx.designContext.cached, true);
  assert.match(ctx.designContext.instruction, /Do not call get_design_context/);
  assert.equal(ctx.screen.page, 'Login');
  const pending = ok(runScript('extract/draft.mjs', ['pending', '--dir', dir]));
  assert.deepEqual(pending.pending.map((p) => p.id), ['login-mobile', 'dashboard-desktop-dark', 'settings-desktop', 'lib-input']);

  // Tokens: variables with light and dark modes, plus inferred raw values.
  const tok = ok(runScript('extract/tokens.mjs', ['--dir', dir]));
  assert.deepEqual(tok.modes, ['light', 'dark']);
  assert.equal(tok.usesVariables, true);
  const tokens = state(dir, 'tokens');
  const primary = tokens.colors.find((c) => c.name === 'primary/500');
  assert.deepEqual(primary.values, { light: '#3b82f6', dark: '#60a5fa' });
  assert.deepEqual(tokens.colors.find((c) => c.name === 'primary/600').values, { light: '#2563eb', dark: '#2563eb' }, 'missing modes fall back to the default');
  assert.equal(tokens.colors.find((c) => c.name === 'primary/500').inferred, false);
  const inferredColors = tokens.colors.filter((c) => c.inferred).map((c) => c.values.light);
  assert.ok(inferredColors.includes('#374151') && inferredColors.includes('#cbd5e1'), inferredColors.join());
  assert.ok(!inferredColors.includes('#3b82f6'), 'variable values are not inferred again');
  const h1 = tokens.typography.find((x) => x.name === 'heading/h1');
  assert.deepEqual([h1.role, h1.fontFamily, h1.fontSize, h1.inferred], ['h1', 'Inter', 32, false]);
  assert.ok(tokens.typography.some((x) => x.inferred && x.fontFamily === 'Poppins' && x.fontSize === 28 && x.fontWeight === 700));
  assert.ok(tokens.shadows.some((s) => s.name === 'shadow/card' && !s.inferred));
  assert.ok(tokens.radius.some((r) => r.name === '12' && r.inferred));
  assert.deepEqual(tokens.fonts.map((f) => f.family).sort(), ['Inter', 'Poppins']);

  const fonts = ok(runScript('extract/fonts.mjs', ['--dir', dir, '--offline']));
  assert.ok(fonts.fonts.every((f) => f.registry === 'skipped'));
  assert.ok(state(dir, 'tokens').fonts.every((f) => f.fallback));

  // Merge.
  const merged = ok(runScript('extract/merge.mjs', ['--dir', dir]));
  assert.deepEqual(merged.pages.map((p) => [p.id, p.route, p.access]), [
    ['login', '/login', 'guest'], ['dashboard', '/dashboard', 'protected'], ['settings', '/settings', 'protected'],
  ]);
  const pages = state(dir, 'pages');
  const login = pages.pages.find((p) => p.id === 'login');
  assert.deepEqual(login.frames.map((f) => f.breakpoint), ['desktop', 'mobile']);
  assert.equal(login.states.error.designed, true, 'the error frame became a state of the login page');
  assert.equal(login.states.error.sourceRef, '12:450');
  assert.deepEqual(login.forms[0].fields.map((f) => f.name), ['email', 'password', 'remember']);
  assert.deepEqual(login.missingBreakpoints, ['tablet']);
  assert.deepEqual(login.sections.map((s) => s.components), [['logo'], ['input', 'checkbox', 'button']]);
  assert.ok(pages.navigation.links.some((l) => l.from === 'login' && l.to === 'dashboard'));
  assert.ok(pages.navigation.links.some((l) => l.from === 'dashboard' && l.to === 'settings'));
  assert.deepEqual(pages.navigation.menus[0].items.map((i) => i.to), ['dashboard', 'settings']);

  const components = state(dir, 'components');
  const names = components.components.map((c) => c.name);
  assert.deepEqual(names, ['Button', 'Checkbox', 'Input', 'LoginCard', 'Logo', 'PrimaryStatCard', 'Sidebar', 'StatCard']);
  const button = components.components.find((c) => c.id === 'button');
  assert.ok(button.variantsSeen.includes('Variant=Primary'));
  assert.deepEqual(button.usedIn, ['login']);
  assert.ok(button.sourceRefs.some((r) => r.ref === '50:2'));
  const input = components.components.find((c) => c.id === 'input');
  assert.deepEqual(input.states, ['default', 'focus', 'error', 'disabled']);
  assert.ok(input.props.some((p) => p.name === 'error'), 'props from the error variant are merged');
  assert.deepEqual(components.components.find((c) => c.id === 'login-card').uses, ['input', 'checkbox', 'button']);
  assert.deepEqual(components.assets.map((a) => [a.id, a.usedBy]), [['logo-mark', ['component:logo', 'page:login']]]);

  // Questions: near-duplicates, the sign-up link, the agent's question, missing breakpoints.
  const kinds = merged.questions.map((q) => q.kind).sort();
  assert.deepEqual(kinds, ['agent', 'merge-components', 'missing-breakpoints', 'navigation', 'page-state']);
  const progress = state(dir, 'progress');
  assert.deepEqual(progress.items.pages.login.dependsOn.filter((d) => d.startsWith('chunk:')), ['chunk:login-desktop', 'chunk:login-error-desktop']);
  assert.ok(progress.items.components.input.dependsOn.includes('token:color/border/default'));
  assert.equal(progress.items.pages.login.route, '/login');

  // Answers are applied and remembered; reruns never duplicate.
  const mergeQ = merged.questions.find((q) => q.kind === 'merge-components');
  const answered = ok(runScript('extract/merge.mjs', ['--dir', dir, '--answer', JSON.stringify({ [mergeQ.id]: 0, 'missing-breakpoints': 0 })]));
  assert.ok(!answered.questions.some((q) => q.kind === 'merge-components' || q.kind === 'missing-breakpoints'));
  const afterMerge = state(dir, 'components');
  const statCard = afterMerge.components.find((c) => c.id === 'stat-card');
  assert.ok(statCard.aliases.includes('PrimaryStatCard'));
  assert.ok(!afterMerge.components.some((c) => c.id === 'primary-stat-card'));
  ok(runScript('extract/merge.mjs', ['--dir', dir, '--set', JSON.stringify({ access: { settings: 'protected' }, routes: { settings: '/account/settings' } })]));
  const again = ok(runScript('extract/merge.mjs', ['--dir', dir]));
  assert.deepEqual(again.pages.find((p) => p.id === 'settings').route, '/account/settings');
  const final = state(dir, 'components');
  assert.equal(final.components.length, new Set(final.components.map((c) => c.id)).size);
  assert.deepEqual(final.components, state(dir, 'components').components);
  assert.equal(JSON.parse(fs.readFileSync(cacheFile(dir, 'answers.json'), 'utf8')).missingBreakpoints, 'derive');
  assert.match(runScript('extract/merge.mjs', ['--dir', dir, '--set', '{"routes":{"x":"no slash"}}']).json.error, /not valid/);

  // Finish with chunks still pending: lock gone, step still in progress, URL cleaned.
  const fin = ok(runScript('extract/finish.mjs', ['--dir', dir, '--url', URL, '--session', SESSION]));
  assert.equal(fin.complete, false);
  assert.equal(fin.lockRemoved, true);
  assert.ok(!fs.existsSync(cacheFile(dir, 'session.json')));
  const config = state(dir, 'config');
  assert.equal(config.source.url, `https://www.figma.com/design/${FILE_KEY}/Acme-App?node-id=0-1`);
  assert.equal(config.source.rootRef, '0:1');
  assert.equal(state(dir, 'progress').steps.extract.status, 'in_progress');
  assert.equal(state(dir, 'progress').extraction.calls.total, 5);
  assert.equal(ok(runScript('extract/preflight.mjs', ['--dir', dir])).status, 'resume');
  assert.equal(ok(runScript('extract/preflight.mjs', ['--dir', dir, '--url', `https://www.figma.com/design/${FILE_KEY}/x?node-id=9-9`])).status, 'different-source');

  // Overview.
  const ov = ok(runScript('overview.mjs', ['--dir', dir]));
  const html = fs.readFileSync(path.join(dir, ov.file), 'utf8');
  assert.match(html, /<title>existing-app · design overview<\/title>/);
  assert.match(html, /primary\/500/);
  assert.match(html, /Content-Security-Policy/);
  assert.doesNotMatch(html, /<script/i);
});

test('finishing after every chunk is done completes the extraction; preflight says complete', (t) => {
  const { dir } = extract(t);
  for (const chunk of ['login-mobile', 'dashboard-desktop-dark', 'settings-desktop', 'lib-input']) {
    const isLib = chunk.startsWith('lib-');
    const ref = { 'login-mobile': '12:400', 'dashboard-desktop-dark': '20:100', 'settings-desktop': '30:1', 'lib-input': '50:10' }[chunk];
    ok(writeDraft(dir, chunk, {
      schemaVersion: 1, chunkId: chunk, ref,
      page: isLib ? null : { sections: [] },
      components: isLib ? [{ name: 'Input', level: 'atom', ref }] : [], assets: [], openQuestions: [],
    }));
  }
  ok(runScript('extract/tokens.mjs', ['--dir', dir]));
  ok(runScript('extract/merge.mjs', ['--dir', dir]));
  const fin = ok(runScript('extract/finish.mjs', ['--dir', dir, '--url', URL, '--session', SESSION]));
  assert.equal(fin.complete, true);
  const progress = state(dir, 'progress');
  assert.equal(progress.steps.extract.status, 'done');
  assert.equal(progress.extraction.estimate, 0);
  assert.ok(state(dir, 'config').source.extractedAt);
  assert.equal(ok(runScript('extract/preflight.mjs', ['--dir', dir, '--url', URL])).status, 'complete');

  // Re-planning without a refresh keeps finished chunks and makes no new work.
  const replan = ok(runScript('extract/plan.mjs', ['--dir', dir, '--root', '0:1', '--file-key', FILE_KEY]));
  assert.deepEqual(replan.pendingChunks, []);
});

test('draft commit rejects invalid drafts and counts attempts', (t) => {
  const { dir } = extract(t);
  const bad = writeDraft(dir, 'settings-desktop', { schemaVersion: 1, chunkId: 'settings-desktop', ref: '30:1', page: { sections: [{ name: '' }] }, components: [], assets: [], openQuestions: [] });
  assert.equal(bad.code, 1);
  assert.match(bad.json.error, /failed validation/);
  assert.ok(bad.json.details.some((e) => e.includes('/page/sections/0')));
  let item = state(dir, 'progress').items.chunks['settings-desktop'];
  assert.deepEqual([item.status, item.attempts], ['pending', 1]);
  const wrong = writeDraft(dir, 'settings-desktop', { schemaVersion: 1, chunkId: 'settings-desktop', ref: '99:9', page: { sections: [] }, components: [], assets: [], openQuestions: [] });
  assert.match(wrong.json.error, /expected "30:1"/);
  item = state(dir, 'progress').items.chunks['settings-desktop'];
  assert.equal(item.attempts, 2);
  assert.match(runScript('extract/draft.mjs', ['commit', '--dir', dir, '--chunk', 'nope']).json.error, /Unknown chunk/);
});
