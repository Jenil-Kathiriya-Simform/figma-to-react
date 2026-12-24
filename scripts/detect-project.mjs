#!/usr/bin/env node
// Read-only analysis of a target folder for /figma-to-react:init.
// Usage: detect-project.mjs [--dir <path>]
// kind: missing | empty | non-project | react-vite | initialized | unsupported |
//       inside-plugin | not-a-directory | invalid-package-json
import { parseCli, run } from './lib/cli.mjs';
import { detectProject } from './lib/project.mjs';

run(async () => {
  const { values } = parseCli({ dir: { type: 'string', default: '.' } });
  return detectProject(values.dir);
});
