#!/usr/bin/env node
// Writes .figma-to-react/reports/overview.html from the local state. Reads
// only local files; makes no network or design-source calls.
//
// Usage: overview.mjs --dir <app>
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCli, run, UserError } from './lib/cli.mjs';
import { questionsPath, readJsonIfExists } from './lib/extract-io.mjs';
import { renderOverview } from './lib/overview.mjs';
import { readState, stateDir, writeFileAtomic } from './lib/state-io.mjs';

run(async () => {
  const { values } = parseCli({ dir: { type: 'string', default: '.' } });
  const dir = path.resolve(values.dir);
  const config = readState(dir, 'config');
  if (!config) throw new UserError('No .figma-to-react/config.json here. Run /figma-to-react:init first.');
  const doc = {
    config,
    tokens: readState(dir, 'tokens'),
    components: readState(dir, 'components'),
    pages: readState(dir, 'pages'),
    progress: readState(dir, 'progress'),
    questions: readJsonIfExists(questionsPath(dir))?.questions ?? [],
  };
  if (!doc.tokens && !doc.components && !doc.pages) {
    throw new UserError('Nothing has been extracted yet. Run /figma-to-react:extract <figma-url> first.');
  }
  const file = path.join(stateDir(dir), 'reports', 'overview.html');
  writeFileAtomic(file, renderOverview(doc));
  return {
    file: path.relative(dir, file),
    url: pathToFileURL(file).href,
    counts: {
      colors: doc.tokens?.colors.length ?? 0,
      typography: doc.tokens?.typography.length ?? 0,
      components: doc.components?.components.length ?? 0,
      pages: doc.pages?.pages.length ?? 0,
      openQuestions: doc.questions.length,
    },
  };
});
