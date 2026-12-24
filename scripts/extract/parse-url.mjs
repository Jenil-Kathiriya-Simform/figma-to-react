#!/usr/bin/env node
// Parses a Figma link into { fileKey, nodeId, fileName }. A node-id is required
// unless --allow-no-node is passed: extracting a whole file at once would use
// too many calls.
//
// Usage: parse-url.mjs --url <figma-url> [--allow-no-node]
import { parseCli, run, UserError } from '../lib/cli.mjs';
import { parseFigmaUrl } from '../lib/figma.mjs';

run(async () => {
  const { values } = parseCli({ url: { type: 'string' }, 'allow-no-node': { type: 'boolean', default: false } });
  if (!values.url) throw new UserError('--url is required');
  let parsed;
  try {
    parsed = parseFigmaUrl(values.url);
  } catch (err) {
    throw new UserError(err.message);
  }
  if (!parsed.nodeId && !values['allow-no-node']) {
    throw new UserError(
      'The link has no node-id. In Figma, right-click the page or frame to extract and choose Copy link to selection, then use that link.',
    );
  }
  return parsed;
});
