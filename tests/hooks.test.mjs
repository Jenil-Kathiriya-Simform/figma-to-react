import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import {
  FILE_KEY, ROOT, SESSION, TOOL_PREFIX, capture, fixture, runHook, runScript, setupApp, startSession, tempDir,
} from './helpers.mjs';

const cache = (dir, ...p) => path.join(dir, '.figma-to-react', 'cache', ...p);
const rawFile = (dir, tool, key) => cache(dir, 'raw', tool, `${key}.json`);
const lockFile = (dir) => cache(dir, 'session.json');
const callLines = (dir) => (fs.existsSync(cache(dir, 'calls.jsonl')) ? fs.readFileSync(cache(dir, 'calls.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

function setLock(dir, patch) {
  const lock = JSON.parse(fs.readFileSync(lockFile(dir), 'utf8'));
  fs.writeFileSync(lockFile(dir), JSON.stringify({ ...lock, ...patch }));
}

test('hooks.json matches Figma read tools under any server prefix', () => {
  const hooks = JSON.parse(fs.readFileSync(path.join(ROOT, 'hooks', 'hooks.json'), 'utf8')).hooks;
  const re = new RegExp(hooks.PostToolUse[0].matcher);
  for (const name of ['mcp__claude_ai_Figma__get_metadata', 'mcp__figma__get_design_context', 'mcp__plugin_figma_figma__get_screenshot', 'mcp__Figma-Desktop__get_variable_defs']) {
    assert.ok(re.test(name), name);
  }
  for (const name of ['mcp__claude_ai_Figma__whoami', 'mcp__claude_ai_Figma__use_figma', 'mcp__other__get_metadata', 'Bash']) {
    assert.ok(!re.test(name), name);
  }
  assert.equal(hooks.PostToolUseFailure[0].matcher, hooks.PostToolUse[0].matcher);
  for (const event of ['PostToolUse', 'PostToolUseFailure', 'SessionStart', 'SessionEnd']) {
    const h = hooks[event][0].hooks[0];
    assert.equal(h.command, 'node');
    assert.match(h.args[0], /^\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/hooks\//);
  }
});

test('capture does nothing without an active lock for this session and file', (t) => {
  const dir = setupApp(t);
  const xml = fixture('metadata-login.xml');

  let res = capture(dir, 'get_metadata', '12:345', xml);
  assert.equal(res.code, 0);
  assert.equal(res.stdout, '');
  assert.ok(!fs.existsSync(rawFile(dir, 'get_metadata', '12-345')), 'no lock');

  assert.equal(startSession(dir).code, 0);
  res = capture(dir, 'get_metadata', '12:345', xml, { session: '99999999-0000-0000-0000-000000000000' });
  assert.equal(res.stdout, '');
  assert.ok(!fs.existsSync(rawFile(dir, 'get_metadata', '12-345')), 'other session');

  res = capture(dir, 'get_metadata', '12:345', xml, { fileKey: 'ZyXwVuTsRqPoNmLkJiHgFe' });
  assert.ok(!fs.existsSync(rawFile(dir, 'get_metadata', '12-345')), 'other file');

  setLock(dir, { expiresAt: new Date(Date.now() - 1000).toISOString() });
  res = capture(dir, 'get_metadata', '12:345', xml);
  assert.ok(!fs.existsSync(rawFile(dir, 'get_metadata', '12-345')), 'expired');
  assert.deepEqual(callLines(dir), []);

  // Not an app at all, and unparseable input: still exit 0 silently.
  const empty = tempDir(t);
  assert.equal(capture(empty, 'get_metadata', '1:2', xml).code, 0);
  assert.equal(runHook('capture.mjs', 'not json').code, 0);
});

test('capture saves responses, logs calls and replaces metadata output with a pointer', (t) => {
  const dir = setupApp(t);
  startSession(dir);
  const res = capture(dir, 'get_metadata', '12:345', fixture('metadata-login.xml'));
  assert.equal(res.code, 0);
  const saved = JSON.parse(fs.readFileSync(rawFile(dir, 'get_metadata', '12-345'), 'utf8'));
  assert.equal(saved.tool, 'get_metadata');
  assert.equal(saved.nodeId, '12:345');
  assert.equal(saved.response[0].text, fixture('metadata-login.xml'));
  const out = res.json.hookSpecificOutput;
  assert.equal(out.hookEventName, 'PostToolUse');
  assert.match(out.updatedToolOutput[0].text, /saved by figma-to-react to \.figma-to-react\/cache\/raw\/get_metadata\/12-345\.json \(13 nodes\)/);
  assert.match(out.updatedToolOutput[0].text, /Login Card/);

  const ctx = capture(dir, 'get_design_context', '12:345', fixture('design-context-login.txt'), { extraInput: { excludeScreenshot: true } });
  assert.equal(ctx.stdout, '', 'design context output is left for the agent');
  assert.ok(fs.existsSync(rawFile(dir, 'get_design_context', '12-345')));
  const calls = callLines(dir);
  assert.deepEqual(calls.map((c) => [c.tool, c.ok]), [['get_metadata', true], ['get_design_context', true]]);
});

test('capture stores inline screenshot images as files', (t) => {
  const dir = setupApp(t);
  startSession(dir);
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').toString('base64');
  const res = capture(dir, 'get_screenshot', '12:345', null, { response: [{ type: 'image', data: png, mimeType: 'image/png' }] });
  assert.equal(res.code, 0);
  const shot = path.join(dir, '.figma-to-react', 'screenshots', '12-345.png');
  assert.ok(fs.existsSync(shot));
  const saved = JSON.parse(fs.readFileSync(rawFile(dir, 'get_screenshot', '12-345'), 'utf8'));
  assert.equal(saved.response[0].type, 'image-file');
  assert.equal(saved.screenshot.status, 'saved');
  assert.match(res.json.hookSpecificOutput.additionalContext, /saved this screenshot/);
});

test('a screenshot URL that cannot be downloaded is recorded for the fallback', (t) => {
  const dir = setupApp(t);
  startSession(dir);
  const res = capture(dir, 'get_screenshot', '12:345', 'Download it from http://insecure.example/img.png');
  const saved = JSON.parse(fs.readFileSync(rawFile(dir, 'get_screenshot', '12-345'), 'utf8'));
  assert.equal(saved.screenshot.status, 'failed');
  assert.match(res.json.hookSpecificOutput.additionalContext, /could not save/);
  const missing = runScript('extract/screenshot.mjs', ['fetch', '--dir', dir, '--node', '12:345']);
  assert.equal(missing.code, 1);
  assert.match(missing.json.error, /no image URL/);
});

test('failures are logged and a rate limit tells Claude to stop', (t) => {
  const dir = setupApp(t);
  startSession(dir);
  const base = { session_id: SESSION, cwd: dir, hook_event_name: 'PostToolUseFailure', tool_name: `${TOOL_PREFIX}get_design_context`, tool_input: { fileKey: FILE_KEY, nodeId: '1:2' } };
  let res = runHook('capture.mjs', { ...base, error: 'Node not found' });
  assert.equal(res.stdout, '');
  assert.ok(!fs.existsSync(cache(dir, 'rate-limit.json')));
  res = runHook('capture.mjs', { ...base, error: 'Error: Rate limit exceeded. You have reached your monthly limit.' });
  assert.equal(res.json.hookSpecificOutput.hookEventName, 'PostToolUseFailure');
  assert.match(res.json.hookSpecificOutput.additionalContext, /Stop calling Figma tools/);
  assert.ok(fs.existsSync(cache(dir, 'rate-limit.json')));
  assert.deepEqual(callLines(dir).map((c) => [c.ok, c.rateLimited]), [[false, false], [false, true]]);

  const status = runScript('extract/calls.mjs', ['status', '--dir', dir]);
  assert.equal(status.json.rateLimited, true);
  const sync = runScript('extract/calls.mjs', ['sync', '--dir', dir]);
  assert.ok(sync.json.limitHitAt);
});

test('session CLI starts, reports and stops the lock', (t) => {
  const dir = setupApp(t);
  assert.match(runScript('extract/session.mjs', ['start', '--dir', dir, '--session', '${CLAUDE_SESSION_ID}', '--file-key', FILE_KEY]).json.error, /session id/);
  const started = startSession(dir);
  assert.equal(started.code, 0);
  assert.ok(Date.parse(started.json.lock.expiresAt) > Date.now());
  const other = runScript('extract/session.mjs', ['start', '--dir', dir, '--session', '99999999-0000-0000-0000-000000000000', '--file-key', FILE_KEY]);
  assert.equal(other.code, 1);
  assert.match(other.json.error, /Another Claude Code session/);
  assert.equal(runScript('extract/session.mjs', ['status', '--dir', dir, '--session', SESSION]).json.active, true);
  assert.equal(runScript('extract/session.mjs', ['stop', '--dir', dir, '--session', SESSION]).json.stopped, true);
  assert.ok(!fs.existsSync(lockFile(dir)));
});

test('an interrupted extraction never leaves the hook active in a later session', (t) => {
  const dir = setupApp(t);
  const start = (source, session) => runHook('session.mjs', { session_id: session, cwd: dir, hook_event_name: 'SessionStart', source });
  const end = (session) => runHook('session.mjs', { session_id: session, cwd: dir, hook_event_name: 'SessionEnd', reason: 'other' });
  const LATER = '99999999-0000-0000-0000-000000000000';

  // Session ended normally: its own lock is removed.
  startSession(dir);
  assert.equal(end(SESSION).stdout, '');
  assert.ok(!fs.existsSync(lockFile(dir)));

  // Session crashed (no SessionEnd): the next session removes the stale lock.
  startSession(dir);
  const res = start('startup', LATER);
  assert.equal(res.stdout, '', 'SessionStart prints nothing into the context');
  assert.ok(!fs.existsSync(lockFile(dir)));

  // Resuming the same session also starts without an active lock.
  startSession(dir);
  start('resume', SESSION);
  assert.ok(!fs.existsSync(lockFile(dir)));

  // Compaction continues the same session and keeps its valid lock.
  startSession(dir);
  start('compact', SESSION);
  assert.ok(fs.existsSync(lockFile(dir)));

  // Another session ending leaves a live lock alone; an expired one goes.
  end(LATER);
  assert.ok(fs.existsSync(lockFile(dir)));
  setLock(dir, { expiresAt: new Date(Date.now() - 1000).toISOString() });
  end(LATER);
  assert.ok(!fs.existsSync(lockFile(dir)));

  const log = fs.readFileSync(cache(dir, 'sessions.jsonl'), 'utf8');
  assert.match(log, /session-start:startup:other-session/);
  assert.match(log, /"why":"expired"/);
});
