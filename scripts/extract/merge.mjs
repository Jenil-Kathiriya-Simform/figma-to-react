#!/usr/bin/env node
// Merges the extractor drafts into components.json and pages.json, applies the
// user's answers and writes the remaining questions to cache/questions.json.
// Deterministic: rerunning with the same drafts and answers gives the same
// result, and never creates duplicates.
//
// Usage: merge.mjs --dir <app> [--answer '{"<questionId>": <optionIndex|value>}'] [--set '<answers patch>']
import fs from 'node:fs';
import path from 'node:path';
import { parseCli, run, UserError } from '../lib/cli.mjs';
import {
  answersPath, draftPath, planPath, questionsPath, readJsonIfExists, screenshotPath, validateInternal, writeJsonAtomic,
} from '../lib/extract-io.mjs';
import { mergeDrafts } from '../lib/merge.mjs';
import { mergePatch, readJson, readState, stateDir, writeState } from '../lib/state-io.mjs';

const ANSWER_KEYS = {
  'page-state': 'pageStates',
  'route-access': 'access',
  'route-conflict': 'routes',
  navigation: 'navigation',
  agent: 'notes',
};

function parseJsonFlag(value, flag) {
  try {
    const parsed = JSON.parse(value);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('must be a JSON object');
    return parsed;
  } catch (err) {
    throw new UserError(`${flag} is not valid: ${err.message}`);
  }
}

/** Turns { questionId: optionIndex | value } into an answers.json patch. */
function answersPatch(byQuestion, questions) {
  let patch = {};
  for (const [qid, choice] of Object.entries(byQuestion)) {
    const q = questions.find((x) => x.id === qid);
    if (!q) throw new UserError(`Unknown question "${qid}". Rerun merge.mjs to see the current questions.`);
    const value = typeof choice === 'number' ? q.options[choice]?.value : choice;
    if (value === undefined) throw new UserError(`Question "${qid}" has no option ${choice}`);
    if (q.kind === 'merge-components') {
      if (typeof value !== 'object') throw new UserError(`Answer "${qid}" with an option index`);
      patch = { ...patch, ...value, keepSeparate: [...(patch.keepSeparate ?? []), ...(value.keepSeparate ?? [])] };
      if (!patch.keepSeparate.length) delete patch.keepSeparate;
    } else if (q.kind === 'missing-breakpoints') {
      patch.missingBreakpoints = value;
    } else {
      const key = ANSWER_KEYS[q.kind];
      const subject = q.kind === 'agent' ? q.id : q.subject;
      patch[key] = { ...(patch[key] ?? {}), [subject]: value };
    }
  }
  return patch;
}

run(async () => {
  const { values } = parseCli({ dir: { type: 'string', default: '.' }, answer: { type: 'string' }, set: { type: 'string' } });
  const dir = path.resolve(values.dir);
  const progress = readState(dir, 'progress');
  if (!progress) throw new UserError('No .figma-to-react/progress.json here. Run /figma-to-react:init first.');
  const plan = readJsonIfExists(planPath(dir));
  if (!plan) throw new UserError('No extraction plan yet. Run plan.mjs first.');

  // Answers: stored ones, plus any given now.
  let answers = readJsonIfExists(answersPath(dir)) ?? {};
  const previousQuestions = readJsonIfExists(questionsPath(dir))?.questions ?? [];
  if (values.answer) answers = mergeAnswers(answers, answersPatch(parseJsonFlag(values.answer, '--answer'), previousQuestions));
  if (values.set) answers = mergeAnswers(answers, parseJsonFlag(values.set, '--set'));
  for (const [page, route] of Object.entries(answers.routes ?? {})) {
    if (route !== '*' && !/^\/([A-Za-z0-9._~:-]+(\/[A-Za-z0-9._~:-]+)*)?$/.test(route)) throw new UserError(`Route "${route}" for ${page} is not valid`);
  }
  for (const [page, access] of Object.entries(answers.access ?? {})) {
    if (!['public', 'guest', 'protected'].includes(access)) throw new UserError(`Access "${access}" for ${page} must be public, guest or protected`);
  }

  // Drafts of finished chunks only.
  const drafts = [];
  const invalid = [];
  for (const chunk of plan.chunks) {
    if (progress.items.chunks[chunk.id]?.status !== 'done') continue;
    const file = draftPath(dir, chunk.id);
    if (!fs.existsSync(file)) continue;
    const draft = readJson(file);
    const errors = validateInternal('extraction-draft', draft);
    if (errors.length) invalid.push({ chunk: chunk.id, errors: errors.slice(0, 5) });
    else drafts.push({ chunkId: chunk.id, draft });
  }
  if (invalid.length) throw new UserError('Some drafts are invalid; commit them again with draft.mjs', invalid);
  const pendingChunks = plan.chunks.filter((c) => progress.items.chunks[c.id]?.status !== 'done').map((c) => c.id);

  const result = mergeDrafts({
    plan, drafts, answers,
    screenshot: (ref) => (fs.existsSync(screenshotPath(dir, ref)) ? path.relative(stateDir(dir), screenshotPath(dir, ref)) : null),
  });

  const components = writeState(dir, 'components', result.components);
  const pages = writeState(dir, 'pages', result.pages);
  writeJsonAtomic(answersPath(dir), answers);
  writeJsonAtomic(questionsPath(dir), { generatedAt: new Date().toISOString(), questions: result.questions });

  // progress.json items, keeping build status of existing items.
  const now = new Date().toISOString();
  const updateItems = (current, deps, extra = () => ({})) => {
    const next = {};
    for (const [id, dependsOn] of Object.entries(deps)) {
      const prev = current[id];
      next[id] = prev
        ? { ...prev, dependsOn, ...extra(id) }
        : { status: 'pending', updatedAt: now, dependsOn, ...extra(id) };
    }
    for (const [id, item] of Object.entries(current)) {
      if (next[id] || item.status === 'pending') continue;
      next[id] = item.status === 'skipped' ? item : { ...item, status: 'skipped', updatedAt: now, reason: 'No longer in the design' };
    }
    return next;
  };
  const latest = readState(dir, 'progress');
  writeState(dir, 'progress', {
    ...latest,
    items: {
      ...latest.items,
      components: updateItems(latest.items.components, result.deps.components),
      pages: updateItems(
        latest.items.pages,
        Object.fromEntries(Object.entries(result.deps.pages).map(([id, d]) => [id, d.dependsOn])),
        (id) => ({ route: result.deps.pages[id].route }),
      ),
    },
  });

  return {
    files: ['.figma-to-react/components.json', '.figma-to-react/pages.json', '.figma-to-react/cache/questions.json'],
    components: components.components.length,
    assets: components.assets.length,
    pages: pages.pages.map((p) => ({ id: p.id, route: p.route, access: p.access, frames: p.frames.length, forms: p.forms.length })),
    links: pages.navigation.links.length,
    pendingChunks,
    questions: result.questions.map((q) => ({ id: q.id, kind: q.kind, question: q.question, options: q.options.map((o) => o.label), default: q.default })),
  };
});

function mergeAnswers(answers, patch) {
  const merged = mergePatch(answers, { ...patch, keepSeparate: undefined });
  delete merged.keepSeparate;
  const keep = [...new Set([...(answers.keepSeparate ?? []), ...(patch.keepSeparate ?? [])])];
  return keep.length ? { ...merged, keepSeparate: keep } : merged;
}
