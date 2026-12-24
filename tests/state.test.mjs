import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { mergePatch } from '../scripts/lib/state-io.mjs';
import { makeReactViteProject, runScript, tempDir } from './helpers.mjs';

function initApp(t) {
  const dir = tempDir(t);
  makeReactViteProject(dir);
  const res = runScript('init-state.mjs', ['--dir', dir, '--mode', 'adopted']);
  assert.equal(res.code, 0, JSON.stringify(res.json));
  return dir;
}

test('mergePatch follows RFC 7386', () => {
  assert.deepEqual(mergePatch({ a: 1, b: { c: 2, d: 3 }, e: [1] }, { b: { c: null, x: 1 }, e: [2], f: 'y' }), {
    a: 1,
    b: { d: 3, x: 1 },
    e: [2],
    f: 'y',
  });
});

test('read returns a document; validate passes for fresh state', (t) => {
  const dir = initApp(t);
  const read = runScript('state.mjs', ['read', 'progress', '--dir', dir]);
  assert.equal(read.code, 0);
  assert.equal(read.json.data.steps.init.status, 'done');
  const v = runScript('state.mjs', ['validate', 'all', '--dir', dir]);
  assert.equal(v.code, 0);
  assert.equal(v.json.results.config.status, 'valid');
  assert.equal(v.json.results.tokens.status, 'no-schema');
});

test('merge applies a valid patch and sets updatedAt', (t) => {
  const dir = initApp(t);
  const patch = { items: { components: { button: { status: 'done', updatedAt: '2026-12-24T10:00:00.000Z', files: ['src/components/atoms/Button/Button.tsx'] } } } };
  const res = runScript('state.mjs', ['merge', 'progress', '--dir', dir], { input: JSON.stringify(patch) });
  assert.equal(res.code, 0, JSON.stringify(res.json));
  const doc = JSON.parse(fs.readFileSync(path.join(dir, '.figma-to-react/progress.json'), 'utf8'));
  assert.equal(doc.items.components.button.status, 'done');
  assert.ok(Date.parse(doc.updatedAt) > 0);
});

test('an invalid write is refused and leaves the file unchanged', (t) => {
  const dir = initApp(t);
  const file = path.join(dir, '.figma-to-react/progress.json');
  const before = fs.readFileSync(file, 'utf8');
  const res = runScript('state.mjs', ['merge', 'progress', '--dir', dir], {
    input: JSON.stringify({ items: { pages: { home: { status: 'finished' } } } }),
  });
  assert.equal(res.code, 1);
  assert.match(res.json.error, /failed schema validation .*; nothing was written/);
  assert.ok(res.json.details.some((d) => d.includes('/items/pages/home/status')));
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  assert.deepEqual(fs.readdirSync(path.dirname(file)).filter((f) => f.endsWith('.tmp')), []);
});

test('outdated is a valid status (refresh invalidation)', (t) => {
  const dir = initApp(t);
  const patch = { items: { pages: { home: { status: 'outdated', updatedAt: '2026-12-24T10:00:00.000Z', reason: 'token:color/primary changed', dependsOn: ['token:color/primary', 'component:button'] } } } };
  const res = runScript('state.mjs', ['merge', 'progress', '--dir', dir], { input: JSON.stringify(patch) });
  assert.equal(res.code, 0, JSON.stringify(res.json));
});

test('rejects unknown state names and bad JSON input', (t) => {
  const dir = initApp(t);
  assert.equal(runScript('state.mjs', ['read', 'secrets', '--dir', dir]).code, 1);
  const bad = runScript('state.mjs', ['merge', 'progress', '--dir', dir], { input: '{not json' });
  assert.equal(bad.code, 1);
  assert.match(bad.json.error, /not valid JSON/);
});
