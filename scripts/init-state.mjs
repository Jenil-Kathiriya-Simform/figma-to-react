#!/usr/bin/env node
// Creates the app's .figma-to-react/ state folder (config.json, progress.json and
// subfolders) and makes sure it is git-ignored. Idempotent: existing valid state
// is kept as is; invalid existing state is reported, never overwritten.
//
// Usage: init-state.mjs --dir <app> --mode scaffolded|adopted [--paths '<json>']
import fs from 'node:fs';
import path from 'node:path';
import { parseCli, run, UserError } from './lib/cli.mjs';
import { DEFAULT_VIEWPORTS, detectProject, readPluginVersion } from './lib/project.mjs';
import {
  STATE_DIR, STATE_SUBDIRS, readState, stateDir, statePath, validateState, writeState,
} from './lib/state-io.mjs';

const IGNORE_LINE = /^\/?\.figma-to-react\/?\s*$/;

function ensureGitignore(dir) {
  const file = path.join(dir, '.gitignore');
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, `# figma-to-react local state\n${STATE_DIR}/\n`);
    return 'created';
  }
  const text = fs.readFileSync(file, 'utf8');
  if (text.split(/\r?\n/).some((line) => IGNORE_LINE.test(line))) return 'present';
  const sep = text.endsWith('\n') || text === '' ? '' : '\n';
  fs.appendFileSync(file, `${sep}\n# figma-to-react local state\n${STATE_DIR}/\n`);
  return 'added';
}

function initialProgress(now) {
  const pending = { status: 'pending' };
  return {
    schemaVersion: 1,
    steps: {
      init: { status: 'done', startedAt: now, completedAt: now },
      extract: pending,
      tokens: pending,
      components: pending,
      pages: pending,
      validation: pending,
    },
    items: { chunks: {}, components: {}, pages: {} },
    extraction: { calls: { total: 0, byTool: {} }, estimate: null, limitHitAt: null },
  };
}

run(async () => {
  const { values } = parseCli({
    dir: { type: 'string', default: '.' },
    mode: { type: 'string' },
    paths: { type: 'string' },
  });
  if (values.mode !== 'scaffolded' && values.mode !== 'adopted') {
    throw new UserError('--mode must be "scaffolded" or "adopted"');
  }
  const dir = path.resolve(values.dir);
  const detection = detectProject(dir);
  if (detection.kind === 'inside-plugin') throw new UserError(detection.reason);
  if (!['react-vite', 'initialized'].includes(detection.kind)) {
    throw new UserError(`Cannot initialize state: target is "${detection.kind}"${detection.reason ? ` (${detection.reason})` : ''}.`);
  }

  let overrides = {};
  if (values.paths) {
    try {
      overrides = JSON.parse(values.paths);
    } catch (err) {
      throw new UserError(`--paths is not valid JSON: ${err.message}`);
    }
  }

  // Validate any existing state before writing anything, so a failure changes nothing.
  const existingConfig = readState(dir, 'config');
  const existingProgress = readState(dir, 'progress');
  for (const [name, doc] of [['config', existingConfig], ['progress', existingProgress]]) {
    if (!doc) continue;
    const errors = validateState(name, doc);
    if (errors.length) throw new UserError(`Existing ${name}.json is invalid; fix or remove it. Nothing was changed.`, errors);
  }

  const now = new Date().toISOString();
  const createdDirs = [];
  for (const sub of STATE_SUBDIRS) {
    const p = path.join(stateDir(dir), sub);
    if (!fs.existsSync(p)) {
      fs.mkdirSync(p, { recursive: true });
      createdDirs.push(`${STATE_DIR}/${sub}`);
    }
  }

  const result = { dir, stateDir: stateDir(dir), createdDirs };

  if (existingConfig) {
    result.config = { file: statePath(dir, 'config'), status: 'kept' };
  } else {
    const paths = { ...detection.paths, ...overrides };
    if (!overrides.tokensCss && overrides.styles) paths.tokensCss = `${paths.styles}/tokens.css`;
    writeState(dir, 'config', {
      schemaVersion: 1,
      createdAt: now,
      pluginVersion: readPluginVersion(),
      project: { name: detection.packageName, mode: values.mode, packageManager: detection.packageManager },
      framework: 'react-vite',
      stack: detection.stack,
      paths,
      source: null,
      viewports: DEFAULT_VIEWPORTS,
    });
    result.config = { file: statePath(dir, 'config'), status: 'created' };
  }

  if (existingProgress) {
    result.progress = { file: statePath(dir, 'progress'), status: 'kept' };
  } else {
    writeState(dir, 'progress', initialProgress(now));
    result.progress = { file: statePath(dir, 'progress'), status: 'created' };
  }

  result.gitignore = ensureGitignore(dir);
  return result;
});
