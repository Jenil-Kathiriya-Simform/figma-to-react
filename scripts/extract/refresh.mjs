#!/usr/bin/env node
// Refreshing an extraction.
//
//   refresh.mjs snapshot --dir <app> [--node <id>]
//       Saves the current state to cache/snapshots/<id>/ and moves the cached
//       responses that must be fetched again into it: always the variables;
//       without --node the root outline (plan.mjs --refresh then finds the
//       changed chunks); with --node every chunk and screenshot of that node.
//   refresh.mjs diff --dir <app> --snapshot <id>
//       Compares the snapshot with the current state and marks dependents of
//       every changed token, component, chunk or page as outdated.
import fs from 'node:fs';
import path from 'node:path';
import { parseCli, run, UserError } from '../lib/cli.mjs';
import {
  draftPath, planPath, rawPath, readJsonIfExists, screenshotPath, snapshotsDir, writeJsonAtomic,
} from '../lib/extract-io.mjs';
import { diffState, markOutdated } from '../lib/refresh.mjs';
import { readState, stateDir, writeState } from '../lib/state-io.mjs';

const SNAPSHOT_ID = /^\d{8}T\d{6}Z(-\d+)?$/;

function moveInto(file, destDir, appDir) {
  if (!fs.existsSync(file)) return null;
  const dest = path.join(destDir, path.relative(appDir, file));
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.renameSync(file, dest);
  return path.relative(appDir, file);
}

run(async () => {
  const { values, positionals } = parseCli(
    { dir: { type: 'string', default: '.' }, node: { type: 'string' }, snapshot: { type: 'string' } },
    { allowPositionals: true },
  );
  const [command] = positionals;
  const dir = path.resolve(values.dir);
  const config = readState(dir, 'config');
  if (!config) throw new UserError('No .figma-to-react/config.json here. Run /figma-to-react:init first.');
  const plan = readJsonIfExists(planPath(dir));
  if (!config.source || !plan) throw new UserError('Nothing to refresh yet: run a normal extract first.');

  if (command === 'snapshot') {
    const base = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    let id = base;
    for (let n = 2; fs.existsSync(path.join(snapshotsDir(dir), id)); n += 1) id = `${base}-${n}`;
    const snap = path.join(snapshotsDir(dir), id);
    fs.mkdirSync(snap, { recursive: true });
    for (const name of ['config', 'tokens', 'components', 'pages', 'progress']) {
      const f = path.join(stateDir(dir), `${name}.json`);
      if (fs.existsSync(f)) fs.copyFileSync(f, path.join(snap, `${name}.json`));
    }
    for (const f of ['plan.json', 'answers.json', 'questions.json']) {
      const src = path.join(stateDir(dir), 'cache', f);
      if (fs.existsSync(src)) fs.copyFileSync(src, path.join(snap, f));
    }

    const dest = path.join(snap, 'invalidated');
    const moved = [];
    const push = (f) => {
      const m = moveInto(f, dest, dir);
      if (m) moved.push(m);
    };
    for (const v of plan.variableSources) push(rawPath(dir, 'get_variable_defs', v.ref));

    let forced = [];
    if (values.node) {
      const node = values.node.replace(/-/g, ':');
      const chunks = plan.chunks.filter((c) => c.ref === node || c.screenRef === node);
      if (!chunks.length && !plan.screens.some((s) => s.ref === node)) {
        throw new UserError(`Node ${node} is not a planned screen, section or library. Use one of the refs in cache/plan.json, or refresh without a node.`);
      }
      for (const c of chunks) {
        push(rawPath(dir, 'get_design_context', c.ref));
        push(draftPath(dir, c.id));
      }
      for (const s of plan.screens.filter((x) => x.ref === node || chunks.some((c) => c.screenRef === x.ref))) push(screenshotPath(dir, s.ref));
      forced = chunks.map((c) => c.id);
      const progress = readState(dir, 'progress');
      const now = new Date().toISOString();
      const items = { ...progress.items.chunks };
      for (const id of forced) items[id] = { ...(items[id] ?? {}), status: 'pending', updatedAt: now, reason: 'Refresh requested for this node' };
      writeState(dir, 'progress', { ...progress, items: { ...progress.items, chunks: items } });
      writeJsonAtomic(path.join(snap, 'forced.json'), { node, chunks: forced });
    } else {
      push(rawPath(dir, 'get_metadata', plan.root.ref));
    }
    return { snapshot: id, path: path.relative(dir, snap), invalidated: moved, forcedChunks: forced, root: plan.root.ref };
  }

  if (command === 'diff') {
    if (!values.snapshot || !SNAPSHOT_ID.test(values.snapshot)) throw new UserError('--snapshot <id> is required (from refresh.mjs snapshot)');
    const snap = path.join(snapshotsDir(dir), values.snapshot);
    if (!fs.existsSync(snap)) throw new UserError(`Snapshot ${values.snapshot} does not exist`);
    const load = (name) => readJsonIfExists(path.join(snap, `${name}.json`));
    const before = { tokens: load('tokens'), components: load('components'), pages: load('pages') };
    const after = { tokens: readState(dir, 'tokens'), components: readState(dir, 'components'), pages: readState(dir, 'pages') };
    const forced = load('forced');
    const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z/.exec(values.snapshot);
    const takenAt = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`);
    const planIsFresh = plan.changes && plan.refreshedAt && Date.parse(plan.refreshedAt) >= takenAt;
    const planChanges = forced ? { changed: forced.chunks, removed: [] } : planIsFresh ? plan.changes : null;
    const diff = diffState(before, after, planChanges);
    const tokensChanged = Object.values(diff.tokens).some((d) => d.changed.length || d.added.length || d.removed.length) || diff.modesChanged || diff.breakpointsChanged;
    const { progress, outdated } = markOutdated(readState(dir, 'progress'), diff.refs, { tokensChanged });
    writeState(dir, 'progress', progress);
    writeJsonAtomic(path.join(snap, 'diff.json'), { diff, outdated });
    return {
      snapshot: values.snapshot,
      tokens: Object.fromEntries(Object.entries(diff.tokens).map(([k, d]) => [k, { changed: d.changed.length, added: d.added.length, removed: d.removed.length }])),
      components: diff.components,
      pages: diff.pages,
      chunks: diff.chunks,
      navigationChanged: diff.navigationChanged,
      outdated,
    };
  }

  throw new UserError('Usage: refresh.mjs snapshot|diff --dir <app> [--node <id>] [--snapshot <id>]');
});
