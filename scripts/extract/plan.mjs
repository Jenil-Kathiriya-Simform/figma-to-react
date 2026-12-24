#!/usr/bin/env node
// Builds .figma-to-react/cache/plan.json from the saved get_metadata response
// and records chunks and the call estimate in progress.json.
//
// Usage: plan.mjs --dir <app> --root <nodeId> --file-key <key> [--mode full|lean]
//                 [--max-nodes N] [--max-height PX] [--refresh --snapshot <id>]
import fs from 'node:fs';
import path from 'node:path';
import { parseCli, run, UserError } from '../lib/cli.mjs';
import {
  draftPath, hasRaw, planPath, rawPath, readJsonIfExists, readRaw, screenshotPath, snapshotsDir,
  validateInternal, writeJsonAtomic,
} from '../lib/extract-io.mjs';
import { buildPlan } from '../lib/plan.mjs';
import { readState, writeState } from '../lib/state-io.mjs';

function moveInto(file, destDir, appDir) {
  if (!fs.existsSync(file)) return null;
  const dest = path.join(destDir, path.relative(appDir, file));
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.renameSync(file, dest);
  return path.relative(appDir, file);
}

run(async () => {
  const { values } = parseCli({
    dir: { type: 'string', default: '.' },
    root: { type: 'string' },
    'file-key': { type: 'string' },
    mode: { type: 'string', default: 'full' },
    'max-nodes': { type: 'string' },
    'max-height': { type: 'string' },
    refresh: { type: 'boolean', default: false },
    snapshot: { type: 'string' },
  });
  const dir = path.resolve(values.dir);
  const progress = readState(dir, 'progress');
  if (!progress) throw new UserError('No .figma-to-react/progress.json here. Run /figma-to-react:init first.');
  if (!['full', 'lean'].includes(values.mode)) throw new UserError('--mode must be full or lean');
  if (!values.root) throw new UserError('--root is required');
  if (!values['file-key']) throw new UserError('--file-key is required');
  const rootRef = values.root.replace(/-/g, ':');

  const raw = readRaw(dir, 'get_metadata', rootRef);
  if (!raw) {
    throw new UserError(`No saved get_metadata response for node ${rootRef}. Call get_metadata for it while the capture lock is active.`);
  }
  const thresholds = {};
  for (const [flag, key] of [['max-nodes', 'maxNodes'], ['max-height', 'maxHeight']]) {
    if (values[flag] === undefined) continue;
    const n = Number(values[flag]);
    if (!Number.isInteger(n) || n < 1) throw new UserError(`--${flag} must be a positive integer`);
    thresholds[key] = n;
  }

  const previous = readJsonIfExists(planPath(dir));
  if (values.refresh && !previous) throw new UserError('Nothing to refresh: there is no previous plan. Run a normal extract first.');
  if (values.refresh && !values.snapshot) throw new UserError('--refresh needs --snapshot <id> from refresh.mjs snapshot');

  let plan;
  try {
    plan = buildPlan(raw.text, {
      rootRef, fileRef: values['file-key'], mode: values.mode, thresholds,
      isCached: (tool, ref) => (tool === 'get_screenshot' ? fs.existsSync(screenshotPath(dir, ref)) : hasRaw(dir, tool, ref)),
      previous: values.refresh ? previous : null,
    });
  } catch (err) {
    throw new UserError(err.message);
  }

  // On refresh, move cached responses for changed or added chunks (and their
  // screens) into the snapshot so they are fetched again.
  const invalidated = [];
  if (values.refresh) {
    const snapDir = path.join(snapshotsDir(dir), values.snapshot);
    if (!fs.existsSync(snapDir)) throw new UserError(`Snapshot ${values.snapshot} does not exist`);
    const dest = path.join(snapDir, 'invalidated');
    const redo = new Set([...plan.changes.changed, ...plan.changes.added]);
    const prevScreens = new Map((previous.screens ?? []).map((s) => [s.ref, s.hash]));
    for (const c of plan.chunks.filter((ch) => redo.has(ch.id))) {
      for (const f of [rawPath(dir, 'get_design_context', c.ref), draftPath(dir, c.id)]) {
        const moved = moveInto(f, dest, dir);
        if (moved) invalidated.push(moved);
      }
    }
    for (const s of plan.screens.filter((sc) => prevScreens.get(sc.ref) !== sc.hash)) {
      const moved = moveInto(screenshotPath(dir, s.ref), dest, dir);
      if (moved) invalidated.push(moved);
    }
    for (const c of plan.changes.removed) {
      const moved = moveInto(draftPath(dir, c), dest, dir);
      if (moved) invalidated.push(moved);
    }
    // Recompute the estimate now that invalidated responses are gone.
    plan = buildPlan(raw.text, {
      rootRef, fileRef: values['file-key'], mode: values.mode, thresholds,
      isCached: (tool, ref) => (tool === 'get_screenshot' ? fs.existsSync(screenshotPath(dir, ref)) : hasRaw(dir, tool, ref)),
      previous,
    });
  }

  const errors = validateInternal('extraction-plan', plan);
  if (errors.length) throw new Error(`Generated plan failed its schema: ${errors.slice(0, 5).join('; ')}`);
  writeJsonAtomic(planPath(dir), plan);

  // progress.json: one item per chunk; keep finished chunks unless they changed.
  const now = new Date().toISOString();
  const chunks = { ...progress.items.chunks };
  const changed = new Set(plan.changes ? [...plan.changes.changed, ...plan.changes.added] : []);
  for (const c of plan.chunks) {
    const prev = chunks[c.id];
    const hasDraft = fs.existsSync(draftPath(dir, c.id));
    if (!prev || changed.has(c.id)) {
      chunks[c.id] = {
        status: hasDraft ? 'done' : 'pending',
        updatedAt: now,
        attempts: prev?.attempts ?? 0,
        ...(prev && changed.has(c.id) ? { reason: 'Changed in the design since the last extraction' } : {}),
      };
    } else if (prev.status === 'done' && !hasDraft) {
      chunks[c.id] = { ...prev, status: 'pending', updatedAt: now, reason: 'Draft missing; extract again' };
    }
  }
  const inPlan = new Set(plan.chunks.map((c) => c.id));
  for (const [id, item] of Object.entries(chunks)) {
    if (!inPlan.has(id) && item.status !== 'skipped') {
      chunks[id] = { ...item, status: 'skipped', updatedAt: now, reason: plan.changes?.removed.includes(id) ? 'Removed from the design' : 'Not in the current plan' };
    }
  }
  const steps = { ...progress.steps };
  steps.extract = { ...steps.extract, status: 'in_progress', startedAt: steps.extract.startedAt ?? now };
  delete steps.extract.completedAt;
  writeState(dir, 'progress', {
    ...progress,
    steps,
    items: { ...progress.items, chunks },
    extraction: { ...progress.extraction, estimate: plan.estimate.remaining },
  });

  const pending = plan.chunks.filter((c) => chunks[c.id].status !== 'done').map((c) => c.id);
  return {
    plan: path.relative(dir, planPath(dir)),
    root: plan.root,
    mode: plan.mode,
    pages: [...new Set(plan.screens.map((s) => s.group))].map((g) => ({
      group: g,
      frames: plan.screens.filter((s) => s.group === g).map((s) => `${s.breakpoint}${s.theme === 'light' ? '' : `/${s.theme}`} ${s.width}x${s.height}`),
    })),
    libraries: plan.libraries.map((l) => l.name),
    chunks: plan.chunks.length,
    pendingChunks: pending,
    uncovered: plan.uncovered.length,
    estimate: plan.estimate,
    ...(plan.changes ? { changes: plan.changes, invalidated } : {}),
  };
});
