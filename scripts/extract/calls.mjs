#!/usr/bin/env node
// Design-source call accounting from cache/calls.jsonl (written by the hook).
//
//   calls.mjs status --dir <app>   counts, failures and whether a rate limit was hit
//   calls.mjs sync   --dir <app>   copies the counts into progress.json
import fs from 'node:fs';
import path from 'node:path';
import { parseCli, run, UserError } from '../lib/cli.mjs';
import { rateLimitPath, readJsonIfExists, summarizeCalls } from '../lib/extract-io.mjs';
import { readState, writeState } from '../lib/state-io.mjs';

run(async () => {
  const { values, positionals } = parseCli({ dir: { type: 'string', default: '.' }, clear: { type: 'boolean', default: false } }, { allowPositionals: true });
  const [command] = positionals;
  const dir = path.resolve(values.dir);
  const progress = readState(dir, 'progress');
  if (!progress) throw new UserError('No .figma-to-react/progress.json here. Run /figma-to-react:init first.');
  const summary = summarizeCalls(dir);
  const rateLimit = readJsonIfExists(rateLimitPath(dir));

  if (command === 'status') {
    return {
      calls: { total: summary.total, byTool: summary.byTool, failed: summary.failed },
      estimateRemaining: progress.extraction.estimate,
      rateLimited: Boolean(rateLimit),
      rateLimit,
    };
  }

  if (command === 'sync') {
    const limitHitAt = rateLimit?.at ?? summary.limitHitAt ?? progress.extraction.limitHitAt ?? null;
    writeState(dir, 'progress', {
      ...progress,
      extraction: { ...progress.extraction, calls: { total: summary.total, byTool: summary.byTool }, limitHitAt },
    });
    // --clear acknowledges a rate limit before retrying in a later run.
    if (values.clear && rateLimit) fs.rmSync(rateLimitPath(dir), { force: true });
    return { calls: { total: summary.total, byTool: summary.byTool, failed: summary.failed }, limitHitAt, cleared: Boolean(values.clear && rateLimit) };
  }

  throw new UserError('Usage: calls.mjs status|sync --dir <app> [--clear]');
});
