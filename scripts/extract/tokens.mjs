#!/usr/bin/env node
// Builds .figma-to-react/tokens.json from saved get_variable_defs and
// get_design_context responses. Makes no design-source calls.
//
// Usage: tokens.mjs --dir <app>
import path from 'node:path';
import { parseCli, run, UserError } from '../lib/cli.mjs';
import { planPath, readJsonIfExists, readRaw } from '../lib/extract-io.mjs';
import { buildTokens } from '../lib/tokens-build.mjs';
import { readState, writeState } from '../lib/state-io.mjs';

run(async () => {
  const { values } = parseCli({ dir: { type: 'string', default: '.' } });
  const dir = path.resolve(values.dir);
  const config = readState(dir, 'config');
  if (!config) throw new UserError('No .figma-to-react/config.json here. Run /figma-to-react:init first.');
  const plan = readJsonIfExists(planPath(dir));
  if (!plan) throw new UserError('No extraction plan yet. Run plan.mjs first.');

  const variableSets = [];
  const missingVariables = [];
  for (const source of plan.variableSources) {
    const raw = readRaw(dir, 'get_variable_defs', source.ref);
    if (raw) variableSets.push({ theme: source.theme, text: raw.text });
    else missingVariables.push(source.ref);
  }
  const designCode = [];
  const missingCode = [];
  for (const chunk of plan.chunks) {
    const raw = readRaw(dir, 'get_design_context', chunk.ref);
    if (raw) designCode.push(raw.text);
    else missingCode.push(chunk.id);
  }

  const previous = readState(dir, 'tokens');
  const tokens = buildTokens({ variableSets, designCode, screens: plan.screens, viewports: config.viewports, previous });
  const doc = writeState(dir, 'tokens', tokens);

  const count = (list) => ({ total: list.length, inferred: list.filter((t) => t.inferred).length });
  return {
    file: '.figma-to-react/tokens.json',
    modes: doc.modes,
    colors: count(doc.colors),
    typography: count(doc.typography),
    spacing: count(doc.spacing),
    radius: count(doc.radius),
    shadows: count(doc.shadows),
    breakpoints: doc.breakpoints.map((b) => `${b.name}>=${b.minWidth}`),
    fonts: doc.fonts.map((f) => `${f.family} ${f.weights.join('/')}`),
    usesVariables: variableSets.length > 0 && doc.colors.some((c) => !c.inferred),
    missing: { variables: missingVariables, designContext: missingCode },
  };
});
