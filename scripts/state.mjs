#!/usr/bin/env node
// The only writer of .figma-to-react/*.json. Validates every document against
// its schema before an atomic write, so a failed write leaves the old file intact.
//
// Usage:
//   state.mjs read <name> [--dir <app>]
//   state.mjs write <name> [--dir <app>]         (full document on stdin)
//   state.mjs merge <name> [--dir <app>]         (RFC 7386 merge patch on stdin)
//   state.mjs validate [<name>|all] [--dir <app>]
//   state.mjs path [--dir <app>]
import fs from 'node:fs';
import { parseCli, readStdin, run, UserError } from './lib/cli.mjs';
import {
  STATE_FILES, StateValidationError, mergePatch, readState, schemaFile, stateDir, statePath, validateState, writeState,
} from './lib/state-io.mjs';

function requireName(name) {
  if (!name) throw new UserError(`Missing state file name. Expected one of: ${STATE_FILES.join(', ')}`);
  if (!STATE_FILES.includes(name)) throw new UserError(`Unknown state file "${name}". Expected one of: ${STATE_FILES.join(', ')}`);
  return name;
}

async function readJsonInput() {
  const raw = (await readStdin()).trim();
  if (!raw) throw new UserError('Expected a JSON document on stdin');
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new UserError(`stdin is not valid JSON: ${err.message}`);
  }
}

function guardedWrite(dir, name, doc) {
  try {
    const written = writeState(dir, name, doc);
    return { file: statePath(dir, name), updatedAt: written.updatedAt };
  } catch (err) {
    if (err instanceof StateValidationError) throw new UserError(`${err.message}; nothing was written`, err.errors.slice(0, 50));
    throw err;
  }
}

run(async () => {
  const { values, positionals } = parseCli({ dir: { type: 'string', default: '.' } }, { allowPositionals: true });
  const [command, nameArg] = positionals;
  const dir = values.dir;

  switch (command) {
    case 'path':
      return { dir: stateDir(dir), exists: fs.existsSync(stateDir(dir)) };

    case 'read': {
      const name = requireName(nameArg);
      const data = readState(dir, name);
      if (data === null) throw new UserError(`${name}.json does not exist yet in ${stateDir(dir)}`);
      return { name, data };
    }

    case 'write': {
      const name = requireName(nameArg);
      return { name, ...guardedWrite(dir, name, await readJsonInput()) };
    }

    case 'merge': {
      const name = requireName(nameArg);
      const current = readState(dir, name);
      if (current === null) throw new UserError(`${name}.json does not exist yet; use "write" for the first version`);
      const patch = await readJsonInput();
      if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) throw new UserError('A merge patch must be a JSON object');
      return { name, ...guardedWrite(dir, name, mergePatch(current, patch)) };
    }

    case 'validate': {
      const names = !nameArg || nameArg === 'all' ? STATE_FILES : [requireName(nameArg)];
      const results = {};
      let valid = true;
      for (const name of names) {
        if (!fs.existsSync(schemaFile(name))) {
          results[name] = { status: 'no-schema' };
          continue;
        }
        const data = readState(dir, name);
        if (data === null) {
          results[name] = { status: 'missing' };
          continue;
        }
        const errors = validateState(name, data);
        results[name] = errors.length ? { status: 'invalid', errors: errors.slice(0, 50) } : { status: 'valid' };
        if (errors.length) valid = false;
      }
      if (!valid) throw new UserError('One or more state files are invalid', results);
      return { results };
    }

    default:
      throw new UserError(`Unknown command "${command ?? ''}". Use read, write, merge, validate or path.`);
  }
});
