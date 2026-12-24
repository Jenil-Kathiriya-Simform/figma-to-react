#!/usr/bin/env node
// Copies the boilerplate into a target folder. Never overwrites an existing file.
//
// Usage:
//   scaffold.mjs --target <dir> --mode new   [--dry-run]
//   scaffold.mjs --target <dir> --mode merge --groups tailwind,routing [--dry-run]
//
// new:   for a missing/empty folder (or a non-project folder the user approved).
//        Copies every template file that doesn't exist; appends missing lines to
//        an existing .gitignore. Refuses when package.json already exists.
// merge: for an existing React + Vite project. Copies only the files of the chosen
//        groups (plus groups they require) that don't exist. Never touches
//        package.json; dependencies are reported for the user to approve.
import fs from 'node:fs';
import path from 'node:path';
import { parseCli, run, UserError } from './lib/cli.mjs';
import {
  TEMPLATE_DIR, TEMPLATE_GROUPS, TEMPLATE_RENAMES, detectProject, listTemplateFiles, packageNameFor,
  readTemplatePackage, resolveGroups,
} from './lib/project.mjs';

function targetPathFor(templateRel) {
  const parts = templateRel.split('/');
  const last = parts.pop();
  return [...parts, TEMPLATE_RENAMES[last] ?? last].join('/');
}

function appendMissingLines(file, templateFile, dryRun) {
  const existing = fs.readFileSync(file, 'utf8');
  const have = new Set(existing.split(/\r?\n/).map((l) => l.trim()));
  const missing = fs
    .readFileSync(templateFile, 'utf8')
    .split(/\r?\n/)
    .filter((l) => l.trim() && !l.trim().startsWith('#') && !have.has(l.trim()));
  if (missing.length && !dryRun) {
    const sep = existing.endsWith('\n') || existing === '' ? '' : '\n';
    fs.appendFileSync(file, `${sep}\n# Added by figma-to-react\n${missing.join('\n')}\n`);
  }
  return missing;
}

run(async () => {
  const { values } = parseCli({
    target: { type: 'string' },
    mode: { type: 'string' },
    groups: { type: 'string' },
    'dry-run': { type: 'boolean', default: false },
  });
  if (!values.target) throw new UserError('--target is required');
  if (values.mode !== 'new' && values.mode !== 'merge') throw new UserError('--mode must be "new" or "merge"');
  const dryRun = values['dry-run'];
  const target = path.resolve(values.target);
  const detection = detectProject(target);

  if (detection.kind === 'inside-plugin') throw new UserError(detection.reason);
  if (detection.kind === 'not-a-directory') throw new UserError(detection.reason);

  let templateFiles;
  let groups = [];
  if (values.mode === 'new') {
    if (!['missing', 'empty', 'non-project'].includes(detection.kind)) {
      throw new UserError(`Refusing --mode new: target is "${detection.kind}". Use --mode merge for an existing project.`);
    }
    templateFiles = listTemplateFiles();
  } else {
    if (!['react-vite', 'initialized'].includes(detection.kind)) {
      throw new UserError(`Refusing --mode merge: target is "${detection.kind}"${detection.reason ? ` (${detection.reason})` : ''}.`);
    }
    if (!values.groups) throw new UserError(`--groups is required for --mode merge. Known: ${Object.keys(TEMPLATE_GROUPS).join(', ')}`);
    try {
      groups = resolveGroups(values.groups.split(',').map((g) => g.trim()).filter(Boolean));
    } catch (err) {
      throw new UserError(err.message);
    }
    const files = new Set();
    for (const g of groups) {
      const def = TEMPLATE_GROUPS[g];
      if (def.skipIfExists?.some((f) => fs.existsSync(path.join(target, f)))) continue;
      def.files.forEach((f) => files.add(f));
    }
    templateFiles = [...files].sort();
  }

  const created = [];
  const skipped = [];
  const appended = {};
  if (!dryRun) fs.mkdirSync(target, { recursive: true });

  for (const rel of templateFiles) {
    const destRel = targetPathFor(rel);
    const dest = path.join(target, destRel);
    const src = path.join(TEMPLATE_DIR, rel);

    if (fs.existsSync(dest)) {
      if (values.mode === 'new' && destRel === '.gitignore') {
        const lines = appendMissingLines(dest, src, dryRun);
        if (lines.length) appended[destRel] = lines;
        else skipped.push(destRel);
      } else {
        skipped.push(destRel);
      }
      continue;
    }

    created.push(destRel);
    if (dryRun) continue;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (rel === 'package.json') {
      const pkg = readTemplatePackage();
      pkg.name = packageNameFor(target);
      fs.writeFileSync(dest, `${JSON.stringify(pkg, null, 2)}\n`, { flag: 'wx' });
    } else {
      fs.copyFileSync(src, dest, fs.constants.COPYFILE_EXCL);
    }
  }

  const result = { target, mode: values.mode, dryRun, created, skipped, appended };
  if (values.mode === 'merge') {
    const versions = { ...readTemplatePackage().dependencies, ...readTemplatePackage().devDependencies };
    const pkg = JSON.parse(fs.readFileSync(path.join(target, 'package.json'), 'utf8'));
    const installed = { ...pkg.dependencies, ...pkg.devDependencies };
    const deps = new Set();
    const devDeps = new Set();
    const manualSteps = [];
    for (const g of groups) {
      const def = TEMPLATE_GROUPS[g];
      for (const d of def.dependencies) if (!installed[d]) (def.devDependencies ? devDeps : deps).add(`${d}@${versions[d]}`);
      manualSteps.push(...(def.manualSteps ?? []).map((step) => ({ group: g, step })));
    }
    Object.assign(result, {
      groups,
      dependencies: [...deps],
      devDependencies: [...devDeps],
      manualSteps,
    });
  }
  return result;
});
