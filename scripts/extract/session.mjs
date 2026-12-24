#!/usr/bin/env node
// Starts, stops and reports the capture lock that turns the response-saving
// hook on for one Claude Code session and one Figma file.
//
// Usage:
//   session.mjs start  --dir <app> --session <id> --file-key <key> [--ttl-minutes 180] [--force]
//   session.mjs stop   --dir <app> [--session <id>] [--force]
//   session.mjs status --dir <app> [--session <id>]
import path from 'node:path';
import { parseCli, run, UserError } from '../lib/cli.mjs';
import { LOCK_TTL_MINUTES, checkLock, isValidSessionId, readLock, removeLock, writeLock } from '../lib/extract-io.mjs';
import { readState } from '../lib/state-io.mjs';

run(async () => {
  const { values, positionals } = parseCli(
    {
      dir: { type: 'string', default: '.' },
      session: { type: 'string' },
      'file-key': { type: 'string' },
      'ttl-minutes': { type: 'string' },
      force: { type: 'boolean', default: false },
    },
    { allowPositionals: true },
  );
  const [command] = positionals;
  const dir = path.resolve(values.dir);
  if (!readState(dir, 'config')) throw new UserError(`${dir} has no .figma-to-react/config.json. Run /figma-to-react:init first.`);

  if (command === 'start') {
    if (!isValidSessionId(values.session)) {
      throw new UserError('--session must be the Claude Code session id (the extract skill passes ${CLAUDE_SESSION_ID}).');
    }
    if (!/^[0-9a-zA-Z]{22,128}$/.test(values['file-key'] ?? '')) throw new UserError('--file-key is missing or invalid');
    const ttl = values['ttl-minutes'] === undefined ? LOCK_TTL_MINUTES : Number(values['ttl-minutes']);
    if (!Number.isInteger(ttl) || ttl < 5 || ttl > 24 * 60) throw new UserError('--ttl-minutes must be an integer from 5 to 1440');

    const existing = readLock(dir);
    if (existing && !existing.corrupt && existing.sessionId !== values.session && !values.force) {
      const gate = checkLock(dir, { sessionId: existing.sessionId });
      if (gate.active) {
        throw new UserError(
          'Another Claude Code session holds the capture lock for this app. Finish or stop that extraction first, or pass --force if it is no longer running.',
          { lock: existing },
        );
      }
    }
    const lock = writeLock(dir, { sessionId: values.session, fileKey: values['file-key'], ttlMinutes: ttl });
    return { started: true, lock };
  }

  if (command === 'stop') {
    const lock = readLock(dir);
    if (!lock) return { stopped: false, reason: 'no-lock' };
    if (!values.force && !lock.corrupt && values.session && lock.sessionId !== values.session) {
      throw new UserError('The capture lock belongs to another session; pass --force to remove it anyway.', { lock });
    }
    removeLock(dir, values.force ? 'stop-forced' : 'stop');
    return { stopped: true };
  }

  if (command === 'status') {
    const lock = readLock(dir);
    const gate = values.session ? checkLock(dir, { sessionId: values.session }) : null;
    return { lock, active: gate ? gate.active : null, reason: gate?.reason ?? null };
  }

  throw new UserError('Usage: session.mjs start|stop|status --dir <app> ...');
});
