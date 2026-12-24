// Paths and helpers for the extraction cache in .figma-to-react/cache/:
//   session.json       capture lock: while it exists and matches the running
//                      session, the capture hook saves design-source responses
//   raw/<tool>/*.json  responses saved by the hook, so nothing is fetched twice
//   calls.jsonl        append-only log of design-source calls (hook)
//   plan.json          screens, chunks and call estimate (plan.mjs)
//   drafts/<id>.json   per-chunk notes from the extractor agent
//   questions.json     open questions for the user (merge.mjs)
//   answers.json       the user's answers, applied on every merge
//   snapshots/<ts>/    state before a refresh (refresh.mjs)
import fs from 'node:fs';
import path from 'node:path';
import { compileSchema } from './json-schema.mjs';
import { nodeKey } from './figma.mjs';
import { PLUGIN_ROOT, readJson, stateDir, writeFileAtomic } from './state-io.mjs';

export const LOCK_TTL_MINUTES = 180;
export const SYSTEM = 'figma';

export const cacheDir = (appDir) => path.join(stateDir(appDir), 'cache');
export const lockPath = (appDir) => path.join(cacheDir(appDir), 'session.json');
export const rawDir = (appDir, tool) => path.join(cacheDir(appDir), 'raw', tool);
export const rawPath = (appDir, tool, nodeId) => path.join(rawDir(appDir, tool), `${nodeKey(nodeId)}.json`);
export const draftsDir = (appDir) => path.join(cacheDir(appDir), 'drafts');
export const draftPath = (appDir, chunkId) => path.join(draftsDir(appDir), `${chunkId}.json`);
export const planPath = (appDir) => path.join(cacheDir(appDir), 'plan.json');
export const callsLogPath = (appDir) => path.join(cacheDir(appDir), 'calls.jsonl');
export const rateLimitPath = (appDir) => path.join(cacheDir(appDir), 'rate-limit.json');
export const questionsPath = (appDir) => path.join(cacheDir(appDir), 'questions.json');
export const answersPath = (appDir) => path.join(cacheDir(appDir), 'answers.json');
export const snapshotsDir = (appDir) => path.join(cacheDir(appDir), 'snapshots');
export const hookLogPath = (appDir) => path.join(cacheDir(appDir), 'hook-errors.log');
export const sessionLogPath = (appDir) => path.join(cacheDir(appDir), 'sessions.jsonl');
export const screenshotsDir = (appDir) => path.join(stateDir(appDir), 'screenshots');
export const screenshotPath = (appDir, nodeId) => path.join(screenshotsDir(appDir), `${nodeKey(nodeId)}.png`);

/** Short tool name from a full MCP tool name, whatever the server prefix. */
export function shortToolName(toolName) {
  return String(toolName).split('__').pop();
}

const internalValidators = new Map();
export function validateInternal(name, data) {
  if (!internalValidators.has(name)) {
    const file = path.join(PLUGIN_ROOT, 'schemas', 'internal', `${name}.schema.json`);
    internalValidators.set(name, compileSchema(JSON.parse(fs.readFileSync(file, 'utf8'))));
  }
  return internalValidators.get(name)(data);
}

export function readJsonIfExists(file) {
  if (!fs.existsSync(file)) return null;
  return readJson(file);
}

export function writeJsonAtomic(file, data) {
  writeFileAtomic(file, `${JSON.stringify(data, null, 2)}\n`);
}

export function appendJsonLine(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${JSON.stringify(obj)}\n`);
}

export function readJsonLines(file) {
  if (!fs.existsSync(file)) return [];
  const out = [];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      // A torn last line from an interrupted append is skipped.
    }
  }
  return out;
}

// ---------- capture lock ----------

const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{7,127}$/;

export function isValidSessionId(id) {
  return typeof id === 'string' && SESSION_ID.test(id);
}

export function readLock(appDir) {
  try {
    return readJsonIfExists(lockPath(appDir));
  } catch {
    return { corrupt: true };
  }
}

/**
 * Decides whether the capture hook may act. Returns { active, lock, reason }.
 * Active only when the lock exists, belongs to this session, has not expired
 * and (when the call names a file) is for the same file.
 */
export function checkLock(appDir, { sessionId, fileKey, now = new Date() } = {}) {
  const lock = readLock(appDir);
  if (!lock) return { active: false, reason: 'no-lock' };
  if (lock.corrupt) return { active: false, reason: 'corrupt-lock' };
  if (!sessionId || lock.sessionId !== sessionId) return { active: false, lock, reason: 'other-session' };
  const expires = Date.parse(lock.expiresAt);
  if (!Number.isFinite(expires) || now.getTime() >= expires) return { active: false, lock, reason: 'expired' };
  if (fileKey && lock.fileKey && fileKey !== lock.fileKey) return { active: false, lock, reason: 'other-file' };
  return { active: true, lock, reason: 'ok' };
}

export function writeLock(appDir, { sessionId, fileKey, ttlMinutes = LOCK_TTL_MINUTES, now = new Date() }) {
  const lock = {
    sessionId,
    fileKey,
    startedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + ttlMinutes * 60_000).toISOString(),
    pid: process.pid,
  };
  writeJsonAtomic(lockPath(appDir), lock);
  return lock;
}

export function removeLock(appDir, why, extra = {}) {
  const lock = readLock(appDir);
  if (!lock) return null;
  fs.rmSync(lockPath(appDir), { force: true });
  appendJsonLine(sessionLogPath(appDir), { at: new Date().toISOString(), event: 'lock-removed', why, sessionId: lock.sessionId ?? null, ...extra });
  return lock;
}

/** The app folders a hook should look at: its cwd, then CLAUDE_PROJECT_DIR. */
export function candidateAppDirs(input, env = process.env) {
  const dirs = [];
  for (const d of [input?.cwd, env.CLAUDE_PROJECT_DIR]) {
    if (typeof d === 'string' && d && path.isAbsolute(d) && !dirs.includes(path.resolve(d))) dirs.push(path.resolve(d));
  }
  return dirs;
}

// ---------- call log ----------

const RATE_LIMIT = /rate.?limit|too many requests|\b429\b|quota|limit (?:reached|exceeded)|exceeded .*limit/i;
export function looksRateLimited(text) {
  return RATE_LIMIT.test(String(text ?? ''));
}

/** Aggregates calls.jsonl: successful calls by tool, failures and the last rate-limit time. */
export function summarizeCalls(appDir) {
  const entries = readJsonLines(callsLogPath(appDir));
  const byTool = {};
  let total = 0;
  let failed = 0;
  let limitHitAt = null;
  for (const e of entries) {
    if (e.ok) {
      total += 1;
      byTool[e.tool] = (byTool[e.tool] ?? 0) + 1;
    } else {
      failed += 1;
      if (e.rateLimited && (!limitHitAt || e.at > limitHitAt)) limitHitAt = e.at;
    }
  }
  return { total, byTool, failed, limitHitAt, entries: entries.length };
}

export function hasRaw(appDir, tool, nodeId) {
  return fs.existsSync(rawPath(appDir, tool, nodeId));
}

/** Reads a raw response saved by the hook; returns { text, record } or null. */
export function readRaw(appDir, tool, nodeId) {
  const record = readJsonIfExists(rawPath(appDir, tool, nodeId));
  if (!record) return null;
  const text = (record.response ?? [])
    .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('\n');
  return { text, record };
}

export function listRaw(appDir, tool) {
  const dir = rawDir(appDir, tool);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => {
      const record = readJson(path.join(dir, f));
      const text = (record.response ?? []).filter((b) => b?.type === 'text').map((b) => b.text).join('\n');
      return { file: path.join(dir, f), record, text };
    });
}
