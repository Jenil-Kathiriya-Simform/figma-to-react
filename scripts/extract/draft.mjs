#!/usr/bin/env node
// Work items for the figma-extractor agent.
//
//   draft.mjs pending --dir <app>                 chunks still to extract
//   draft.mjs context --dir <app> --chunk <id>    what the agent needs for one chunk
//   draft.mjs commit  --dir <app> --chunk <id>    validate the agent's draft, mark the chunk done
import fs from 'node:fs';
import path from 'node:path';
import { parseCli, run, UserError } from '../lib/cli.mjs';
import {
  draftPath, draftsDir, hasRaw, planPath, rawPath, readJsonIfExists, screenshotPath, validateInternal,
} from '../lib/extract-io.mjs';
import { readJson, readState, writeState } from '../lib/state-io.mjs';

const rel = (dir, f) => path.relative(dir, f);

function loadPlan(dir) {
  const plan = readJsonIfExists(planPath(dir));
  if (!plan) throw new UserError('No extraction plan yet. Run plan.mjs first.');
  return plan;
}

function chunkOf(plan, id) {
  const chunk = plan.chunks.find((c) => c.id === id);
  if (!chunk) throw new UserError(`Unknown chunk "${id}"`, { chunks: plan.chunks.map((c) => c.id) });
  return chunk;
}

function knownComponentNames(dir) {
  const names = new Set();
  if (!fs.existsSync(draftsDir(dir))) return [];
  for (const f of fs.readdirSync(draftsDir(dir)).filter((x) => x.endsWith('.json'))) {
    try {
      for (const c of readJson(path.join(draftsDir(dir), f)).components ?? []) names.add(c.name);
    } catch {
      // An unreadable draft is reported by commit, not here.
    }
  }
  return [...names].sort();
}

run(async () => {
  const { values, positionals } = parseCli(
    { dir: { type: 'string', default: '.' }, chunk: { type: 'string' } },
    { allowPositionals: true },
  );
  const [command] = positionals;
  const dir = path.resolve(values.dir);
  const plan = loadPlan(dir);
  const progress = readState(dir, 'progress');

  if (command === 'pending') {
    const pending = plan.chunks
      .filter((c) => progress.items.chunks[c.id]?.status !== 'done')
      .map((c) => ({ id: c.id, kind: c.kind, ref: c.ref, name: c.name, cached: hasRaw(dir, 'get_design_context', c.ref) }));
    return { total: plan.chunks.length, done: plan.chunks.length - pending.length, pending };
  }

  if (command === 'context') {
    if (!values.chunk) throw new UserError('--chunk is required');
    const chunk = chunkOf(plan, values.chunk);
    const screen = plan.screens.find((s) => s.ref === chunk.screenRef) ?? null;
    const siblings = screen ? plan.screens.filter((s) => s.group === screen.group) : [];
    const cached = hasRaw(dir, 'get_design_context', chunk.ref);
    const shot = screen && fs.existsSync(screenshotPath(dir, screen.ref)) ? rel(dir, screenshotPath(dir, screen.ref)) : null;
    return {
      fileKey: plan.fileRef,
      chunk,
      screen: screen && { ref: screen.ref, name: screen.name, page: screen.groupName, breakpoint: screen.breakpoint, theme: screen.theme, width: screen.width, height: screen.height },
      otherFramesOfPage: siblings.filter((s) => s.ref !== screen.ref).map((s) => ({ ref: s.ref, breakpoint: s.breakpoint, theme: s.theme })),
      otherPages: [...new Set(plan.screens.map((s) => s.groupName ?? s.group))].filter((n) => n !== screen?.groupName),
      designContext: cached
        ? { cached: true, file: rel(dir, rawPath(dir, 'get_design_context', chunk.ref)), instruction: 'Read this file. Do not call get_design_context again.' }
        : { cached: false, instruction: `Call get_design_context once with fileKey ${plan.fileRef}, nodeId ${chunk.ref} and excludeScreenshot true.` },
      screenshot: shot,
      uncovered: plan.uncovered.filter((u) => u.screenRef === chunk.screenRef).map((u) => u.name),
      knownComponents: knownComponentNames(dir),
      draftFile: rel(dir, draftPath(dir, chunk.id)),
    };
  }

  if (command === 'commit') {
    if (!values.chunk) throw new UserError('--chunk is required');
    const chunk = chunkOf(plan, values.chunk);
    const file = draftPath(dir, chunk.id);
    if (!fs.existsSync(file)) throw new UserError(`No draft at ${rel(dir, file)}. Write it first.`);
    const now = new Date().toISOString();
    const item = progress.items.chunks[chunk.id] ?? { status: 'pending', updatedAt: now };
    const fail = (message, details) => {
      const attempts = (item.attempts ?? 0) + 1;
      writeState(dir, 'progress', {
        ...progress,
        items: { ...progress.items, chunks: { ...progress.items.chunks, [chunk.id]: { ...item, status: attempts >= 3 ? 'failed' : 'pending', attempts, updatedAt: now, reason: message.slice(0, 500) } } },
      });
      throw new UserError(message, details);
    };
    let draft;
    try {
      draft = readJson(file);
    } catch (err) {
      fail(`Draft is not valid JSON: ${err.message}`);
    }
    const errors = validateInternal('extraction-draft', draft);
    if (errors.length) fail(`Draft for ${chunk.id} failed validation; fix these and commit again`, errors.slice(0, 30));
    if (draft.chunkId !== chunk.id) fail(`Draft chunkId is "${draft.chunkId}", expected "${chunk.id}"`);
    if (draft.ref.replace(/-/g, ':') !== chunk.ref) fail(`Draft ref is "${draft.ref}", expected "${chunk.ref}"`);
    if (chunk.kind !== 'library' && draft.page === null) fail('page must be an object for screen and section chunks');

    writeState(dir, 'progress', {
      ...progress,
      items: { ...progress.items, chunks: { ...progress.items.chunks, [chunk.id]: { status: 'done', updatedAt: now, attempts: item.attempts ?? 0, files: [rel(dir, file)] } } },
    });
    return {
      chunk: chunk.id,
      components: draft.components.length,
      assets: draft.assets.length,
      sections: draft.page?.sections.length ?? 0,
      forms: draft.page?.forms?.length ?? 0,
      openQuestions: draft.openQuestions,
    };
  }

  throw new UserError('Usage: draft.mjs pending|context|commit --dir <app> [--chunk <id>]');
});
