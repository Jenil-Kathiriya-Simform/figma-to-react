import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildPlan, diffChunks } from '../scripts/lib/plan.mjs';
import { validateInternal } from '../scripts/lib/extract-io.mjs';
import { FILE_KEY, fixture } from './helpers.mjs';

function largeFrameXml({ cardHeight = 200 } = {}) {
  const leaves = (prefix, n) => Array.from({ length: n }, (_, i) => `<text id="${prefix}:${i}" name="Item ${i}" x="0" y="${i * 10}" width="100" height="10" />`).join('');
  return `<frame id="9:1" name="Landing - Desktop" x="0" y="0" width="1440" height="5200">
    <frame id="9:2" name="Header" x="0" y="0" width="1440" height="80">${leaves('91', 10)}</frame>
    <frame id="9:3" name="Hero" x="0" y="80" width="1440" height="800">${leaves('92', 30)}</frame>
    <frame id="9:4" name="Features" x="0" y="880" width="1440" height="3000">
      <frame id="9:5" name="Feature Grid" x="0" y="0" width="1440" height="2000">${leaves('93', 300)}</frame>
      <frame id="9:6" name="Feature Card" x="0" y="2000" width="1440" height="${cardHeight}">${leaves('94', 250)}</frame>
    </frame>
    <rectangle id="9:7" name="Divider" x="0" y="3880" width="1440" height="1" />
    <frame id="9:8" name="Footer" x="0" y="3881" width="1440" height="300">${leaves('95', 20)}</frame>
  </frame>`;
}

test('plans screens, page groups, themes and component libraries', () => {
  const plan = buildPlan(fixture('metadata-page.xml'), { rootRef: '0:1', fileRef: FILE_KEY });
  assert.deepEqual(validateInternal('extraction-plan', plan), []);
  const groups = [...new Set(plan.screens.map((s) => s.group))];
  assert.deepEqual(groups, ['login', 'login-error', 'dashboard', 'settings']);
  assert.ok(!plan.screens.some((s) => s.ref === '31:1'), 'hidden frame skipped');
  assert.ok(!plan.screens.some((s) => s.ref === '40:1'), 'text node is not a screen');
  const login = plan.screens.filter((s) => s.group === 'login');
  assert.deepEqual(login.map((s) => [s.breakpoint, s.primary]), [['desktop', true], ['mobile', false]]);
  const dark = plan.screens.find((s) => s.ref === '20:100');
  assert.deepEqual([dark.group, dark.theme, dark.primary], ['dashboard', 'dark', false]);
  assert.deepEqual(plan.libraries.map((l) => l.name), ['Button', 'Input']);
  assert.deepEqual(plan.variableSources, [{ ref: '12:345', theme: 'light' }, { ref: '20:100', theme: 'dark' }]);
  assert.deepEqual(plan.estimate.byTool, { metadata: 1, variables: 2, designContext: 8, screenshot: 6 });
  assert.equal(plan.estimate.total, 17);
  assert.deepEqual(plan.estimate.alternative, { mode: 'lean', total: 15, remaining: 15 });
});

test('lean mode fetches reference code for one frame per page only', () => {
  const plan = buildPlan(fixture('metadata-page.xml'), { rootRef: '0:1', fileRef: FILE_KEY, mode: 'lean' });
  assert.deepEqual(plan.chunks.map((c) => c.id), ['login-desktop', 'login-error-desktop', 'dashboard-desktop', 'settings-desktop', 'lib-button', 'lib-input']);
  assert.equal(plan.estimate.byTool.screenshot, 6, 'screenshots still cover every frame');
});

test('cached responses reduce the remaining estimate', () => {
  const cached = new Set(['get_metadata:0:1', 'get_design_context:12:345', 'get_screenshot:12:345']);
  const plan = buildPlan(fixture('metadata-page.xml'), {
    rootRef: '0:1', fileRef: FILE_KEY, isCached: (tool, ref) => cached.has(`${tool}:${ref}`),
  });
  assert.equal(plan.estimate.cached, 3);
  assert.equal(plan.estimate.remaining, 14);
});

test('a single frame link plans one screen chunk', () => {
  const plan = buildPlan(fixture('metadata-login.xml'), { rootRef: '12:345', fileRef: FILE_KEY });
  assert.deepEqual(plan.chunks.map((c) => [c.id, c.kind, c.ref]), [['login-desktop', 'screen', '12:345']]);
  assert.equal(plan.estimate.total, 4);
});

test('large frames split into section chunks; small leftovers are listed as uncovered', () => {
  const plan = buildPlan(largeFrameXml(), { rootRef: '9:1', fileRef: FILE_KEY });
  assert.deepEqual(validateInternal('extraction-plan', plan), []);
  assert.deepEqual(plan.chunks.map((c) => c.id), [
    'landing-desktop-header', 'landing-desktop-hero', 'landing-desktop-feature-grid',
    'landing-desktop-feature-card', 'landing-desktop-footer',
  ]);
  assert.ok(plan.chunks.every((c) => c.kind === 'section' && c.screenRef === '9:1'));
  assert.deepEqual(plan.uncovered.map((u) => u.name), ['Divider']);
  assert.equal(plan.estimate.byTool.screenshot, 1);
});

test('refresh diff finds changed, added and removed chunks', () => {
  const before = buildPlan(largeFrameXml(), { rootRef: '9:1', fileRef: FILE_KEY });
  const after = buildPlan(largeFrameXml({ cardHeight: 240 }), { rootRef: '9:1', fileRef: FILE_KEY, previous: before });
  assert.deepEqual(after.changes.changed, ['landing-desktop-feature-card']);
  assert.equal(after.changes.unchanged.length, 4);
  assert.equal(after.createdAt, before.createdAt);
  assert.ok(after.refreshedAt);
  assert.deepEqual(diffChunks([{ id: 'a', hash: '1', ref: 'x' }], [{ id: 'b', hash: '2', ref: 'y' }]), {
    changed: [], added: ['b'], removed: ['a'], unchanged: [],
  });
});
