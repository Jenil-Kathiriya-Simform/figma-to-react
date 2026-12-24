import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { diffState, markOutdated } from '../scripts/lib/refresh.mjs';
import { FILE_KEY, SESSION, capture, fixture, runScript, setupApp, startSession } from './helpers.mjs';

const NOW = '2026-12-24T10:00:00.000Z';
const item = (status, dependsOn = [], extra = {}) => ({ status, updatedAt: NOW, dependsOn, ...extra });
const state = (dir, name) => JSON.parse(fs.readFileSync(path.join(dir, '.figma-to-react', `${name}.json`), 'utf8'));
const ok = (res) => {
  assert.equal(res.code, 0, JSON.stringify(res.json, null, 2));
  return res.json;
};

function progressWith(components, pages) {
  const step = { status: 'done' };
  return {
    schemaVersion: 1, updatedAt: NOW,
    steps: { init: step, extract: step, tokens: step, components: step, pages: step, validation: step },
    items: { chunks: {}, components, pages },
    extraction: { calls: { total: 0, byTool: {} }, estimate: null, limitHitAt: null },
  };
}

test('a changed token marks dependents outdated, transitively through components to pages', () => {
  const progress = progressWith(
    {
      button: item('done', ['token:color/primary/500']),
      'login-card': item('done', ['component:button']),
      sidebar: item('done', ['token:color/neutral/900']),
      checkbox: item('pending', ['token:color/primary/500']),
    },
    {
      login: item('done', ['component:login-card'], { route: '/login', validation: { status: 'done', score: 91 } }),
      dashboard: item('done', ['component:sidebar'], { route: '/dashboard' }),
    },
  );
  const { progress: next, outdated } = markOutdated(progress, ['token:color/primary/500'], { now: NOW, tokensChanged: true });
  assert.deepEqual(outdated, { components: ['button', 'login-card'], pages: ['login'] });
  assert.equal(next.items.components.button.status, 'outdated');
  assert.match(next.items.components.button.reason, /token:color\/primary\/500/);
  assert.match(next.items.pages.login.reason, /component:login-card/);
  assert.equal(next.items.pages.login.validation.status, 'outdated');
  assert.equal(next.items.components.checkbox.status, 'pending', 'pending items are left alone');
  assert.equal(next.items.components.sidebar.status, 'done');
  assert.equal(next.items.pages.dashboard.status, 'done');
  for (const step of ['tokens', 'components', 'pages', 'validation']) assert.equal(next.steps[step].status, 'outdated', step);
  assert.equal(next.steps.extract.status, 'done');
});

test('diffState reports token, component and page changes as refs and ignores cosmetic fields', () => {
  const tokens = (hex) => ({ modes: ['light'], colors: [{ name: 'primary/500', values: { light: hex }, inferred: false }], typography: [], spacing: [], radius: [], shadows: [], breakpoints: [] });
  const comp = (desc, usedIn) => ({ components: [{ id: 'button', name: 'Button', description: desc, usedIn }] });
  const pages = (title, shot) => ({ pages: [{ id: 'login', title, frames: [{ breakpoint: 'desktop', screenshot: shot }] }], navigation: { links: [], menus: [] } });
  const same = diffState(
    { tokens: tokens('#3b82f6'), components: comp('A', ['login']), pages: pages('Sign in', 'a.png') },
    { tokens: tokens('#3b82f6'), components: comp('A', ['login', 'home']), pages: pages('Sign in', 'b.png') },
  );
  assert.deepEqual(same.refs, []);
  const changed = diffState(
    { tokens: tokens('#3b82f6'), components: comp('A', []), pages: pages('Sign in', null) },
    { tokens: tokens('#2563eb'), components: comp('B', []), pages: pages('Log in', null) },
    { changed: ['login-desktop'], removed: ['old'] },
  );
  assert.deepEqual(changed.refs, ['chunk:login-desktop', 'chunk:old', 'component:button', 'page:login', 'token:color/primary/500']);
});

test('refresh: snapshot, re-plan with changed geometry, re-extract only what changed, mark outdated', (t) => {
  const dir = setupApp(t);
  const url = `https://www.figma.com/design/${FILE_KEY}/App?node-id=12-345`;
  ok(startSession(dir));
  capture(dir, 'get_metadata', '12:345', fixture('metadata-login.xml'));
  ok(runScript('extract/plan.mjs', ['--dir', dir, '--root', '12:345', '--file-key', FILE_KEY]));
  capture(dir, 'get_variable_defs', '12:345', fixture('variable-defs-light.txt'));
  capture(dir, 'get_design_context', '12:345', fixture('design-context-login.txt'));
  const draftFile = path.join(dir, '.figma-to-react', 'cache', 'drafts', 'login-desktop.json');
  fs.mkdirSync(path.dirname(draftFile), { recursive: true });
  fs.copyFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'fixtures', 'figma', 'draft-login-desktop.json'), draftFile);
  ok(runScript('extract/draft.mjs', ['commit', '--dir', dir, '--chunk', 'login-desktop']));
  ok(runScript('extract/tokens.mjs', ['--dir', dir]));
  ok(runScript('extract/merge.mjs', ['--dir', dir]));
  ok(runScript('extract/finish.mjs', ['--dir', dir, '--url', url, '--session', SESSION]));

  // Pretend the app was built from this extraction.
  const built = state(dir, 'progress');
  for (const id of Object.keys(built.items.components)) built.items.components[id].status = 'done';
  built.items.pages.login.status = 'done';
  fs.writeFileSync(path.join(dir, '.figma-to-react', 'progress.json'), JSON.stringify(built));

  // Refresh: the designer changed the primary color and the card layout.
  ok(startSession(dir));
  const snap = ok(runScript('extract/refresh.mjs', ['snapshot', '--dir', dir]));
  assert.deepEqual(snap.invalidated.sort(), ['.figma-to-react/cache/raw/get_metadata/12-345.json', '.figma-to-react/cache/raw/get_variable_defs/12-345.json']);
  capture(dir, 'get_metadata', '12:345', fixture('metadata-login.xml').replace('width="336" height="40"', 'width="336" height="56"'));
  const replan = ok(runScript('extract/plan.mjs', ['--dir', dir, '--root', '12:345', '--file-key', FILE_KEY, '--refresh', '--snapshot', snap.snapshot]));
  assert.deepEqual(replan.changes.changed, ['login-desktop']);
  assert.deepEqual(replan.pendingChunks, ['login-desktop']);
  assert.ok(replan.invalidated.includes('.figma-to-react/cache/raw/get_design_context/12-345.json'));
  assert.equal(replan.estimate.remaining, 3, 'variables, reference code and screenshot are fetched again; the outline is cached');
  assert.ok(fs.existsSync(path.join(dir, '.figma-to-react', 'cache', 'snapshots', snap.snapshot, 'invalidated', '.figma-to-react', 'cache', 'drafts', 'login-desktop.json')));

  capture(dir, 'get_variable_defs', '12:345', fixture('variable-defs-light.txt').replace('"Primary/500":"#3B82F6"', '"Primary/500":"#1D4ED8"'));
  capture(dir, 'get_design_context', '12:345', fixture('design-context-login.txt'));
  fs.copyFileSync(path.join(dir, '.figma-to-react', 'cache', 'snapshots', snap.snapshot, 'invalidated', '.figma-to-react', 'cache', 'drafts', 'login-desktop.json'), draftFile);
  ok(runScript('extract/draft.mjs', ['commit', '--dir', dir, '--chunk', 'login-desktop']));
  ok(runScript('extract/tokens.mjs', ['--dir', dir]));
  ok(runScript('extract/merge.mjs', ['--dir', dir]));
  const diff = ok(runScript('extract/refresh.mjs', ['diff', '--dir', dir, '--snapshot', snap.snapshot]));
  assert.equal(diff.tokens.color.changed, 1);
  assert.deepEqual(diff.chunks.changed, ['login-desktop']);
  assert.ok(diff.outdated.components.includes('button'), JSON.stringify(diff.outdated));
  assert.deepEqual(diff.outdated.pages, ['login']);
  const after = state(dir, 'progress');
  assert.equal(after.items.components.button.status, 'outdated');
  assert.equal(after.items.pages.login.status, 'outdated');
  assert.equal(after.steps.tokens.status, 'pending', 'tokens were never built, so they are not outdated');
  ok(runScript('extract/finish.mjs', ['--dir', dir, '--url', url, '--session', SESSION]));
});

test('refresh of one node forces only its chunks to be fetched again', (t) => {
  const dir = setupApp(t);
  ok(startSession(dir));
  capture(dir, 'get_metadata', '0:1', fixture('metadata-page.xml'));
  ok(runScript('extract/plan.mjs', ['--dir', dir, '--root', '0:1', '--file-key', FILE_KEY]));
  capture(dir, 'get_design_context', '20:1', fixture('design-context-novars.txt'));
  ok(runScript('extract/finish.mjs', ['--dir', dir, '--url', `https://www.figma.com/design/${FILE_KEY}/App?node-id=0-1`, '--session', SESSION]));
  const snap = ok(runScript('extract/refresh.mjs', ['snapshot', '--dir', dir, '--node', '20-1']));
  assert.deepEqual(snap.forcedChunks, ['dashboard-desktop']);
  assert.ok(snap.invalidated.includes('.figma-to-react/cache/raw/get_design_context/20-1.json'));
  assert.equal(state(dir, 'progress').items.chunks['dashboard-desktop'].reason, 'Refresh requested for this node');
  assert.match(runScript('extract/refresh.mjs', ['snapshot', '--dir', dir, '--node', '77:7']).json.error, /not a planned screen/);
});
