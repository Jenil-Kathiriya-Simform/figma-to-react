#!/usr/bin/env node
// First step of the extract command: checks the app state and the link, and
// says whether this is a new extraction, a resume, already complete, or a
// different design than the one already extracted. Makes no calls.
//
// Usage: preflight.mjs --dir <app> [--url <figma-url>]
import fs from 'node:fs';
import path from 'node:path';
import { parseCli, run, UserError } from '../lib/cli.mjs';
import { parseFigmaUrl } from '../lib/figma.mjs';
import {
  draftPath, hasRaw, planPath, questionsPath, rateLimitPath, readJsonIfExists, readLock, summarizeCalls,
} from '../lib/extract-io.mjs';
import { readState, stateDir, validateState } from '../lib/state-io.mjs';

run(async () => {
  const { values } = parseCli({ dir: { type: 'string', default: '.' }, url: { type: 'string' } });
  const dir = path.resolve(values.dir);
  const config = readState(dir, 'config');
  const progress = readState(dir, 'progress');
  if (!config || !progress) {
    throw new UserError(`${dir} is not set up for figma-to-react (no .figma-to-react/config.json). Start Claude Code in the app folder, or run /figma-to-react:init first.`);
  }
  for (const [name, doc] of [['config', config], ['progress', progress]]) {
    const errors = validateState(name, doc);
    if (errors.length) throw new UserError(`.figma-to-react/${name}.json is invalid; fix it before extracting.`, errors.slice(0, 10));
  }

  const plan = readJsonIfExists(planPath(dir));
  const source = config.source;
  let link = null;
  if (values.url) {
    try {
      link = parseFigmaUrl(values.url);
    } catch (err) {
      throw new UserError(err.message);
    }
    if (!link.nodeId) throw new UserError('The link has no node-id. In Figma, right-click the page or frame and choose Copy link to selection.');
  } else if (!source && !plan) {
    throw new UserError('Pass a Figma link with a node-id: /figma-to-react:extract <url>');
  }

  const fileKey = link?.fileKey ?? source?.fileRef ?? plan?.fileRef;
  const rootRef = link?.nodeId ?? source?.rootRef ?? plan?.root.ref;
  const previousFile = source?.fileRef ?? plan?.fileRef ?? null;
  const previousRoot = source?.rootRef ?? plan?.root.ref ?? null;

  let status;
  if (previousFile && (previousFile !== fileKey || previousRoot !== rootRef)) status = 'different-source';
  else if (!plan) status = hasRaw(dir, 'get_metadata', rootRef) ? 'resume' : 'new';
  else {
    const pending = plan.chunks.filter((c) => progress.items.chunks[c.id]?.status !== 'done' || !fs.existsSync(draftPath(dir, c.id)));
    const outputs = ['tokens', 'components', 'pages'].every((n) => fs.existsSync(path.join(stateDir(dir), `${n}.json`)));
    status = pending.length || !outputs || progress.steps.extract.status !== 'done' ? 'resume' : 'complete';
  }

  const lock = readLock(dir);
  const calls = summarizeCalls(dir);
  return {
    status,
    fileKey,
    rootRef,
    ...(status === 'different-source' ? { previous: { fileKey: previousFile, rootRef: previousRoot } } : {}),
    plan: plan ? { mode: plan.mode, chunks: plan.chunks.length, estimateRemaining: progress.extraction.estimate } : null,
    cached: { metadata: hasRaw(dir, 'get_metadata', rootRef) },
    rateLimit: readJsonIfExists(rateLimitPath(dir)),
    lock: lock ? { sessionId: lock.sessionId ?? null, expiresAt: lock.expiresAt ?? null } : null,
    callsSoFar: calls.total,
    openQuestions: readJsonIfExists(questionsPath(dir))?.questions.length ?? 0,
  };
});
