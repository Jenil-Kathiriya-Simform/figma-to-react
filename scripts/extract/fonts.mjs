#!/usr/bin/env node
// Checks how each font family in tokens.json can be provided to the app:
// already linked by the app, a system font, available as an @fontsource npm
// package, or installed only on this machine. Records status and a suggested
// provision in tokens.json. Installs nothing.
//
// Usage: fonts.mjs --dir <app> [--offline]
//   --offline  skip the npm registry lookup (no network access)
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseCli, run, UserError } from '../lib/cli.mjs';
import { readState, writeState } from '../lib/state-io.mjs';

const SYSTEM_FONTS = /^(arial|helvetica|helvetica neue|georgia|times|times new roman|verdana|tahoma|trebuchet ms|courier|courier new|segoe ui|system-ui|-apple-system|sf pro( (text|display|rounded))?|sf mono|menlo|monaco|consolas)$/i;
const SERIF = /serif|georgia|times|garamond|playfair|merriweather|lora|baskerville|caslon|didot|bodoni|crimson|libre caslon|pt serif|noto serif/i;
const MONO = /mono|code|courier|consolas|menlo|monaco/i;

function fontSlug(family) {
  return family.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function fallbackFor(family) {
  if (MONO.test(family)) return 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  if (SERIF.test(family) && !/sans/i.test(family)) return 'ui-serif, Georgia, "Times New Roman", serif';
  return 'ui-sans-serif, system-ui, sans-serif';
}

function installedFamilies() {
  const res = spawnSync('fc-list', [':', 'family'], { encoding: 'utf8', timeout: 5000 });
  if (res.status !== 0 || !res.stdout) return null;
  return new Set(res.stdout.split('\n').flatMap((l) => l.split(',')).map((f) => f.trim().toLowerCase()).filter(Boolean));
}

async function registryHas(pkg) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`https://registry.npmjs.org/${pkg.replace('/', '%2F')}`, {
      headers: { accept: 'application/vnd.npm.install-v1+json' },
      signal: controller.signal,
    });
    if (res.status === 404) return 'not-found';
    if (!res.ok) return 'unreachable';
    await res.arrayBuffer();
    return 'available';
  } catch {
    return 'unreachable';
  } finally {
    clearTimeout(timer);
  }
}

function readStylesText(dir, config) {
  const stylesDir = path.join(dir, config.paths.styles);
  const files = [path.join(dir, config.paths.src, 'index.css')];
  if (fs.existsSync(stylesDir)) for (const f of fs.readdirSync(stylesDir)) if (f.endsWith('.css')) files.push(path.join(stylesDir, f));
  return files.filter((f) => fs.existsSync(f)).map((f) => fs.readFileSync(f, 'utf8')).join('\n');
}

run(async () => {
  const { values } = parseCli({ dir: { type: 'string', default: '.' }, offline: { type: 'boolean', default: false } });
  const dir = path.resolve(values.dir);
  const config = readState(dir, 'config');
  const tokens = readState(dir, 'tokens');
  if (!config) throw new UserError('No .figma-to-react/config.json here. Run /figma-to-react:init first.');
  if (!tokens) throw new UserError('No tokens.json yet. Run tokens.mjs first.');

  let pkg = {};
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  } catch {
    // A missing package.json just means nothing is linked yet.
  }
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const styles = readStylesText(dir, config);
  const installed = installedFamilies();
  const report = [];

  const fonts = [];
  for (const font of tokens.fonts) {
    const slug = fontSlug(font.family);
    const linkedPkg = [`@fontsource/${slug}`, `@fontsource-variable/${slug}`].find((p) => deps[p]);
    const inCss = new RegExp(`@font-face[^}]*font-family:\\s*["']?${font.family.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']?`, 'i').test(styles);
    const onMachine = installed ? installed.has(font.family.toLowerCase()) : null;
    let registry = 'skipped';
    let status;
    let provision = font.provision;
    let packageName = font.package;

    if (linkedPkg) {
      status = 'linked';
      provision = 'fontsource';
      packageName = linkedPkg;
    } else if (inCss) {
      status = 'linked';
      provision = 'self-hosted';
    } else if (SYSTEM_FONTS.test(font.family)) {
      status = onMachine === false ? 'missing' : onMachine ? 'installed' : 'unknown';
      if (provision === 'undecided') provision = 'system';
    } else {
      status = onMachine === null ? 'unknown' : onMachine ? 'installed' : 'missing';
      if (!values.offline) registry = await registryHas(`@fontsource/${slug}`);
      if (provision === 'undecided' && registry === 'available') {
        provision = 'fontsource';
        packageName = `@fontsource/${slug}`;
      }
    }

    const next = { ...font, status, provision, fallback: font.fallback ?? fallbackFor(font.family) };
    if (packageName && provision === 'fontsource') next.package = packageName;
    else delete next.package;
    fonts.push(next);
    report.push({
      family: font.family,
      weights: font.weights,
      status,
      provision,
      package: next.package ?? null,
      registry,
      ...(provision === 'fontsource' && status !== 'linked' ? { install: `npm install ${next.package}` } : {}),
      ...(provision === 'undecided' ? { action: 'Ask for the font files (self-hosted) or choose a fallback.' } : {}),
    });
  }

  writeState(dir, 'tokens', { ...tokens, fonts });
  return { fonts: report, offline: values.offline, fcList: installed !== null };
});
