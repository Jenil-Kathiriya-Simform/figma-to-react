// Reading, validating and atomically writing the files in an app's
// .figma-to-react/ folder. All state writes go through writeState(), which
// refuses to write a document that fails its JSON schema.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileSchema } from './json-schema.mjs';

export const STATE_DIR = '.figma-to-react';
export const STATE_FILES = ['config', 'tokens', 'components', 'pages', 'progress'];
export const STATE_SUBDIRS = ['screenshots', 'reports', 'cache'];

export const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export function stateDir(appDir) {
  return path.join(path.resolve(appDir), STATE_DIR);
}

export function statePath(appDir, name) {
  assertKnown(name);
  return path.join(stateDir(appDir), `${name}.json`);
}

function assertKnown(name) {
  if (!STATE_FILES.includes(name)) {
    throw new Error(`Unknown state file "${name}". Expected one of: ${STATE_FILES.join(', ')}`);
  }
}

const validators = new Map();
export function schemaFile(name) {
  return path.join(PLUGIN_ROOT, 'schemas', `${name}.schema.json`);
}

function validatorFor(name) {
  assertKnown(name);
  if (!validators.has(name)) {
    const file = schemaFile(name);
    if (!fs.existsSync(file)) throw new Error(`Schema for "${name}" is not available in this plugin version`);
    validators.set(name, compileSchema(JSON.parse(fs.readFileSync(file, 'utf8'))));
  }
  return validators.get(name);
}

export function validateState(name, data) {
  return validatorFor(name)(data);
}

export function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Returns the parsed state document, or null when the file does not exist. */
export function readState(appDir, name) {
  const file = statePath(appDir, name);
  if (!fs.existsSync(file)) return null;
  try {
    return readJson(file);
  } catch (err) {
    throw new Error(`${path.relative(process.cwd(), file) || file} is not valid JSON: ${err.message}`);
  }
}

export class StateValidationError extends Error {
  constructor(name, errors) {
    super(`${name}.json failed schema validation (${errors.length} error${errors.length === 1 ? '' : 's'})`);
    this.errors = errors;
  }
}

/** Write via temp file + rename so an interrupted write never leaves a truncated file. */
export function writeFileAtomic(file, contents) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${Date.now()}.tmp`);
  const fd = fs.openSync(tmp, 'w');
  try {
    fs.writeSync(fd, contents);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
}

export function writeState(appDir, name, data, { now = new Date() } = {}) {
  const doc = { ...data, updatedAt: now.toISOString() };
  const errors = validateState(name, doc);
  if (errors.length) throw new StateValidationError(name, errors);
  writeFileAtomic(statePath(appDir, name), `${JSON.stringify(doc, null, 2)}\n`);
  return doc;
}

/** RFC 7386 JSON Merge Patch: objects merge recursively, null deletes, arrays replace. */
export function mergePatch(target, patch) {
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) return patch;
  const out = target !== null && typeof target === 'object' && !Array.isArray(target) ? { ...target } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete out[key];
    else out[key] = mergePatch(out[key], value);
  }
  return out;
}
