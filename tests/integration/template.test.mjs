// Integration tests for the boilerplate: scaffold it, install the locked
// dependencies, and check the guarantees generated apps rely on.
// Needs network for `npm ci` and takes about a minute, so it only runs when
// F2R_INTEGRATION=1:
//   F2R_INTEGRATION=1 node --test 'tests/integration/*.test.mjs'
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { runScript } from '../helpers.mjs';

const enabled = process.env.F2R_INTEGRATION === '1';
let app;

/** Child env without any VITE_* / KEEP_SOURCE_IDS values leaking from the caller. */
function cleanEnv(extra = {}) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('VITE_') || key === 'KEEP_SOURCE_IDS') delete env[key];
  return { ...env, CI: '1', ...extra };
}

function run(cmd, args, extraEnv) {
  const res = spawnSync(cmd, args, { cwd: app, env: cleanEnv(extraEnv), encoding: 'utf8' });
  assert.equal(res.status, 0, `${cmd} ${args.join(' ')} failed:\n${res.stdout}\n${res.stderr}`);
  return res;
}

function distContains(outDir, needle) {
  const stack = [path.join(app, outDir)];
  while (stack.length) {
    const dir = stack.pop();
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (fs.readFileSync(full, 'utf8').includes(needle)) return true;
    }
  }
  return false;
}

function freePort() {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(0, () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

describe('boilerplate', { skip: !enabled && 'set F2R_INTEGRATION=1 to run', timeout: 600_000 }, () => {
  before(() => {
    app = fs.mkdtempSync(path.join(os.tmpdir(), 'f2r-int-'));
    const res = runScript('scaffold.mjs', ['--target', app, '--mode', 'new']);
    assert.equal(res.code, 0, JSON.stringify(res.json));
    run('npm', ['ci', '--no-audit', '--no-fund']);
  });

  after(() => {
    if (app) fs.rmSync(app, { recursive: true, force: true });
  });

  test('npm run check passes (typecheck, lint, format, build)', () => {
    run('npm', ['run', 'check']);
  });

  test('a default production build has no mock code and no data-source-id', () => {
    run('npx', ['vite', 'build', '--outDir', 'dist-default']);
    assert.equal(distContains('dist-default', 'mock-token-'), false, 'mock handlers must not ship');
    assert.equal(distContains('dist-default', 'mockBaseQuery'), false, 'mock base query must not ship');
    assert.equal(distContains('dist-default', 'data-source-id'), false);
  });

  test('mocks ship only when VITE_USE_MOCKS=true is set for the build', () => {
    run('npx', ['vite', 'build', '--outDir', 'dist-mocks'], { VITE_USE_MOCKS: 'true' });
    assert.equal(distContains('dist-mocks', 'mock-token-'), true);
    run('npx', ['vite', 'build', '--outDir', 'dist-false'], { VITE_USE_MOCKS: 'false' });
    assert.equal(distContains('dist-false', 'mock-token-'), false);
  });

  test('KEEP_SOURCE_IDS=true keeps data-source-id in a build (for validating a preview)', () => {
    run('npx', ['vite', 'build', '--outDir', 'dist-ids'], { KEEP_SOURCE_IDS: 'true' });
    assert.equal(distContains('dist-ids', 'data-source-id'), true);
  });

  test('the dev server serves data-source-id and enables mocks via .env.development', async () => {
    const port = await freePort();
    const server = spawn('npx', ['vite', '--port', String(port), '--strictPort'], {
      cwd: app,
      env: cleanEnv(),
      stdio: 'ignore',
      detached: true,
    });
    try {
      const base = `http://localhost:${port}`;
      let page;
      for (let i = 0; i < 60 && !page; i += 1) {
        try {
          const res = await fetch(`${base}/src/pages/HomePage/HomePage.tsx`);
          if (res.ok) page = await res.text();
        } catch {
          await new Promise((r) => setTimeout(r, 500));
        }
      }
      assert.ok(page, 'dev server did not start');
      assert.match(page, /data-source-id/);
      const env = await (await fetch(`${base}/src/config/env.ts`)).text();
      assert.match(env, /"VITE_USE_MOCKS":\s*"true"/);
    } finally {
      process.kill(-server.pid, 'SIGTERM');
    }
  });
});
