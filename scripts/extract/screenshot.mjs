#!/usr/bin/env node
// Screenshots of the planned frames.
//
//   screenshot.mjs missing --dir <app>               frames with no screenshot yet
//   screenshot.mjs fetch   --dir <app> --node <id>   retry the download from the
//                                                    saved get_screenshot response
import fs from 'node:fs';
import path from 'node:path';
import { parseCli, run, UserError } from '../lib/cli.mjs';
import { planPath, readJsonIfExists, readRaw, screenshotPath } from '../lib/extract-io.mjs';
import { downloadScreenshot, findScreenshotUrl } from '../lib/screenshot.mjs';

run(async () => {
  const { values, positionals } = parseCli({ dir: { type: 'string', default: '.' }, node: { type: 'string' } }, { allowPositionals: true });
  const [command] = positionals;
  const dir = path.resolve(values.dir);

  if (command === 'missing') {
    const plan = readJsonIfExists(planPath(dir));
    if (!plan) throw new UserError('No extraction plan yet. Run plan.mjs first.');
    const missing = plan.screens.filter((s) => !fs.existsSync(screenshotPath(dir, s.ref)));
    return {
      total: plan.screens.length,
      missing: missing.map((s) => ({ ref: s.ref, name: s.name, savedResponse: Boolean(readRaw(dir, 'get_screenshot', s.ref)) })),
    };
  }

  if (command === 'fetch') {
    if (!values.node) throw new UserError('--node is required');
    const node = values.node.replace(/-/g, ':');
    const target = screenshotPath(dir, node);
    if (fs.existsSync(target)) return { saved: true, file: path.relative(dir, target), downloaded: false };
    const raw = readRaw(dir, 'get_screenshot', node);
    if (!raw) throw new UserError(`No saved get_screenshot response for ${node}. Call get_screenshot for it while the capture lock is active.`);
    const url = findScreenshotUrl(raw.text);
    if (!url) throw new UserError('The saved response has no image URL. Call get_screenshot again.');
    const res = await downloadScreenshot(url, target);
    if (!res.ok) {
      throw new UserError(`Download failed: ${res.error}. The URL may have expired; call get_screenshot again for this node.`);
    }
    return { saved: true, file: path.relative(dir, target), downloaded: true, bytes: res.bytes };
  }

  throw new UserError('Usage: screenshot.mjs missing|fetch --dir <app> [--node <id>]');
});
