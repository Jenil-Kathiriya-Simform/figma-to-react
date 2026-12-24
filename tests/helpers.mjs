import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** A fresh temp folder outside the plugin root (apps may never be created inside it). */
export function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'f2r-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Runs a plugin script; returns { code, json }. */
export function runScript(script, args = [], { input } = {}) {
  const res = spawnSync(process.execPath, [path.join(ROOT, 'scripts', script), ...args], {
    input,
    encoding: 'utf8',
  });
  let json;
  try {
    json = JSON.parse(res.stdout);
  } catch {
    throw new Error(`${script} did not print JSON.\nstdout: ${res.stdout}\nstderr: ${res.stderr}`);
  }
  return { code: res.status, json };
}

export function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

/** Minimal React + Vite + TS project on disk. */
export function makeReactViteProject(dir, { deps = {}, devDeps = {}, files = {} } = {}) {
  writeJson(path.join(dir, 'package.json'), {
    name: 'existing-app',
    dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0', ...deps },
    devDependencies: { vite: '^7.0.0', typescript: '^5.8.0', ...devDeps },
  });
  writeJson(path.join(dir, 'tsconfig.json'), { compilerOptions: { strict: true } });
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), content);
  }
}
