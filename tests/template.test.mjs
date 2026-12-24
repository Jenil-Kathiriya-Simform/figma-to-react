import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ROOT } from './helpers.mjs';

const TEMPLATE = path.join(ROOT, 'templates', 'boilerplate');
const lock = JSON.parse(fs.readFileSync(path.join(TEMPLATE, 'package-lock.json'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(TEMPLATE, 'package.json'), 'utf8'));

test('package-lock.json resolves every package from the public npm registry over https', () => {
  // inBundle entries ship inside their parent's tarball and have no URL of their own.
  const entries = Object.entries(lock.packages).filter(([key, meta]) => key !== '' && !meta.inBundle);
  assert.ok(entries.length > 100);
  const offenders = entries
    .filter(([, meta]) => !meta.link)
    .filter(([, meta]) => !String(meta.resolved ?? '').startsWith('https://registry.npmjs.org/'))
    .map(([key, meta]) => `${key}: ${meta.resolved}`);
  assert.deepEqual(offenders, []);
  assert.deepEqual(entries.filter(([, meta]) => meta.link).map(([key]) => key), [], 'no linked packages');
  for (const [key, meta] of entries) assert.ok(meta.integrity, `${key} has no integrity hash`);
});

test('package-lock.json is in sync with package.json', () => {
  const root = lock.packages[''];
  assert.deepEqual(root.dependencies, pkg.dependencies);
  assert.deepEqual(root.devDependencies, pkg.devDependencies);
});

test('mocks are opt-in: only .env.development enables them', () => {
  const dev = fs.readFileSync(path.join(TEMPLATE, '.env.development'), 'utf8');
  assert.match(dev, /^VITE_USE_MOCKS=true$/m);
  const example = fs.readFileSync(path.join(TEMPLATE, '.env.example'), 'utf8');
  assert.match(example, /^VITE_USE_MOCKS=false$/m);
  assert.equal(fs.existsSync(path.join(TEMPLATE, '.env.production')), false);
  const envTs = fs.readFileSync(path.join(TEMPLATE, 'src/config/env.ts'), 'utf8');
  assert.match(envTs, /import\.meta\.env\.VITE_USE_MOCKS === 'true'/);
  assert.doesNotMatch(envTs, /VITE_USE_MOCKS \?\?/, 'no default that turns mocks on');
});
