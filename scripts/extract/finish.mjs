#!/usr/bin/env node
// Ends an extraction run: syncs call counts, records the design source in
// config.json, marks the extract step done (or leaves it in progress when
// chunks are still pending, for example after a rate limit) and removes the
// capture lock so the hook is inactive from here on.
//
// Usage: finish.mjs --dir <app> --url <figma-url> [--session <id>]
import fs from 'node:fs';
import path from 'node:path';
import { parseCli, run, UserError } from '../lib/cli.mjs';
import { parseFigmaUrl } from '../lib/figma.mjs';
import { planPath, rateLimitPath, readJsonIfExists, readLock, removeLock, summarizeCalls } from '../lib/extract-io.mjs';
import { readState, writeState } from '../lib/state-io.mjs';

function cleanUrl(raw, nodeId) {
  // Keep only what identifies the design; drop tracking and share parameters.
  const u = new URL(raw);
  const out = new URL(`${u.origin}${u.pathname}`);
  if (nodeId) out.searchParams.set('node-id', nodeId.replace(/:/g, '-'));
  return out.toString();
}

run(async () => {
  const { values } = parseCli({ dir: { type: 'string', default: '.' }, url: { type: 'string' }, session: { type: 'string' } });
  const dir = path.resolve(values.dir);
  const config = readState(dir, 'config');
  const progress = readState(dir, 'progress');
  if (!config || !progress) throw new UserError('No .figma-to-react state here. Run /figma-to-react:init first.');
  if (!values.url) throw new UserError('--url is required');
  let parsed;
  try {
    parsed = parseFigmaUrl(values.url);
  } catch (err) {
    throw new UserError(err.message);
  }
  const plan = readJsonIfExists(planPath(dir));
  if (!plan) throw new UserError('No extraction plan; nothing to finish.');
  if (plan.fileRef !== parsed.fileKey) throw new UserError('The URL is for a different file than the plan.');

  // The lock goes first, so the hook is off even if a later step fails.
  const lock = readLock(dir);
  let lockRemoved = false;
  if (lock && (lock.corrupt || !values.session || lock.sessionId === values.session)) {
    removeLock(dir, 'finish');
    lockRemoved = true;
  }

  const calls = summarizeCalls(dir);
  const rateLimit = readJsonIfExists(rateLimitPath(dir));
  const pending = plan.chunks.filter((c) => progress.items.chunks[c.id]?.status !== 'done').map((c) => c.id);
  const hasOutputs = ['tokens', 'components', 'pages'].every((n) => fs.existsSync(path.join(dir, '.figma-to-react', `${n}.json`)));
  const complete = pending.length === 0 && hasOutputs;
  const now = new Date().toISOString();

  writeState(dir, 'config', {
    ...config,
    source: {
      system: 'figma',
      url: cleanUrl(values.url, plan.root.ref),
      fileRef: parsed.fileKey,
      rootRef: plan.root.ref,
      ...(parsed.fileName ? { fileName: parsed.fileName } : {}),
      extractedAt: complete ? now : config.source?.extractedAt ?? null,
    },
  });

  const steps = { ...progress.steps };
  steps.extract = complete
    ? { status: 'done', startedAt: steps.extract.startedAt ?? now, completedAt: now }
    : { status: 'in_progress', startedAt: steps.extract.startedAt ?? now, note: rateLimit ? 'Paused at the design-source rate limit' : `${pending.length} chunk(s) still pending` };
  writeState(dir, 'progress', {
    ...progress,
    steps,
    extraction: {
      ...progress.extraction,
      calls: { total: calls.total, byTool: calls.byTool },
      estimate: complete ? 0 : progress.extraction.estimate,
      limitHitAt: rateLimit?.at ?? calls.limitHitAt ?? progress.extraction.limitHitAt,
    },
  });

  return {
    complete,
    pendingChunks: pending,
    rateLimited: Boolean(rateLimit),
    calls: { total: calls.total, byTool: calls.byTool, failed: calls.failed },
    lockRemoved,
    next: complete ? '/figma-to-react:overview' : '/figma-to-react:extract <same url> (resumes; finished chunks are not fetched again)',
  };
});
