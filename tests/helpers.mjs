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

export const FIXTURES = path.join(ROOT, 'tests', 'fixtures', 'figma');
export const fixture = (name) => fs.readFileSync(path.join(FIXTURES, name), 'utf8');
export const FILE_KEY = 'AbCdEfGhIjKlMnOpQrStUv';
export const SESSION = '11111111-2222-3333-4444-555555555555';
export const TOOL_PREFIX = 'mcp__claude_ai_Figma__';

/** Environment for hook processes, without this session's own Claude Code variables. */
function hookEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  delete env.CLAUDE_PROJECT_DIR;
  return env;
}

/** Runs a hook script with a JSON payload on stdin; returns { code, stdout, json }. */
export function runHook(script, payload, { env } = {}) {
  const res = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'hooks', script)], {
    input: typeof payload === 'string' ? payload : JSON.stringify(payload),
    encoding: 'utf8',
    env: hookEnv(env),
  });
  let json = null;
  try {
    json = res.stdout ? JSON.parse(res.stdout) : null;
  } catch {
    json = undefined;
  }
  return { code: res.status, stdout: res.stdout, stderr: res.stderr, json };
}

/** A React + Vite project with initialized .figma-to-react state. */
export function setupApp(t) {
  const dir = tempDir(t);
  makeReactViteProject(dir);
  const res = runScript('init-state.mjs', ['--dir', dir, '--mode', 'adopted']);
  if (res.code !== 0) throw new Error(`init-state failed: ${JSON.stringify(res.json)}`);
  return dir;
}

/** Simulates the PostToolUse hook firing after a Figma tool call. */
export function capture(dir, tool, nodeId, text, { session = SESSION, fileKey = FILE_KEY, extraInput = {}, response } = {}) {
  return runHook('capture.mjs', {
    session_id: session,
    cwd: dir,
    hook_event_name: 'PostToolUse',
    tool_name: `${TOOL_PREFIX}${tool}`,
    tool_input: { fileKey, nodeId, ...extraInput },
    tool_response: response ?? [{ type: 'text', text }],
  });
}

export function startSession(dir, { session = SESSION, fileKey = FILE_KEY } = {}) {
  return runScript('extract/session.mjs', ['start', '--dir', dir, '--session', session, '--file-key', fileKey]);
}
