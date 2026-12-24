#!/usr/bin/env node
// SessionStart / SessionEnd hook: makes sure an interrupted extraction never
// leaves the capture hook active in a later session.
//
// SessionEnd: removes the capture lock if it belongs to the ending session.
// SessionStart: removes any lock left by another session, and any lock that
//   has expired. After /compact (same session continuing) a valid own lock is
//   kept; on startup, resume, clear and fork every lock is removed, so the
//   extract command has to start a new one explicitly.
//
// Prints nothing (SessionStart stdout would be added to Claude's context),
// never fails, and is fast enough for the 1.5 s SessionEnd budget.
import { candidateAppDirs, checkLock, readLock, removeLock } from '../lib/extract-io.mjs';

setTimeout(() => process.exit(0), 1200).unref();

async function readStdin() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8');
}

function cleanup(appDir, input, now = new Date()) {
  const lock = readLock(appDir);
  if (!lock) return null;
  const event = input.hook_event_name;
  if (event === 'SessionEnd') {
    if (lock.corrupt || lock.sessionId === input.session_id) return removeLock(appDir, 'session-end', { reason: input.reason ?? null }) && 'removed';
    const gate = checkLock(appDir, { sessionId: lock.sessionId, now });
    if (gate.reason === 'expired') return removeLock(appDir, 'expired') && 'removed';
    return 'kept';
  }
  if (event === 'SessionStart') {
    const gate = checkLock(appDir, { sessionId: input.session_id, now });
    if (input.source === 'compact' && gate.active) return 'kept';
    return removeLock(appDir, `session-start:${input.source ?? 'unknown'}:${gate.reason}`) && 'removed';
  }
  return null;
}

async function main() {
  let input;
  try {
    input = JSON.parse(await readStdin());
  } catch {
    return;
  }
  for (const appDir of candidateAppDirs(input)) {
    try {
      cleanup(appDir, input);
    } catch {
      // Cleanup is best effort; the lock also expires on its own.
    }
  }
}

main().catch(() => {}).finally(() => {
  process.exitCode = 0;
});
