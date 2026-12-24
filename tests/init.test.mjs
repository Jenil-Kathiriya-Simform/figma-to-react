import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { listTemplateFiles } from '../scripts/lib/project.mjs';
import { makeReactViteProject, ROOT, runScript, tempDir } from './helpers.mjs';

const detect = (dir) => runScript('detect-project.mjs', ['--dir', dir]).json;

test('detect: empty, missing and non-project folders', (t) => {
  const dir = tempDir(t);
  assert.equal(detect(dir).kind, 'empty');
  fs.writeFileSync(path.join(dir, 'README.md'), '# hi');
  fs.mkdirSync(path.join(dir, '.git'));
  assert.equal(detect(dir).kind, 'empty', 'README and .git are ignorable');
  assert.equal(detect(path.join(dir, 'new-app')).kind, 'missing');
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');
  const res = detect(dir);
  assert.equal(res.kind, 'non-project');
  assert.deepEqual(res.entries, ['notes.txt']);
});

test('detect: refuses the plugin folder and anything inside it', () => {
  assert.equal(detect(ROOT).kind, 'inside-plugin');
  assert.equal(detect(path.join(ROOT, 'templates', 'x')).kind, 'inside-plugin');
});

test('detect: unsupported stacks', (t) => {
  const cases = [
    [{ deps: { next: '^15.0.0' } }, 'next'],
    [{ deps: { 'react-scripts': '^5.0.0' } }, 'create-react-app'],
  ];
  for (const [opts, name] of cases) {
    const dir = tempDir(t);
    makeReactViteProject(dir, opts);
    const res = detect(dir);
    assert.equal(res.kind, 'unsupported');
    assert.equal(res.framework.name, name);
  }
  const js = tempDir(t);
  fs.writeFileSync(path.join(js, 'package.json'), JSON.stringify({ dependencies: { react: '^19' }, devDependencies: { vite: '^7' } }));
  assert.match(detect(js).reason, /TypeScript is required/);
});

test('detect: existing React + Vite project stack, paths, components and gaps', (t) => {
  const dir = tempDir(t);
  makeReactViteProject(dir, {
    deps: { 'react-router-dom': '^6.22.0', '@tanstack/react-query': '^5.0.0' },
    devDeps: { tailwindcss: '^3.4.0', eslint: '^9.0.0' },
    files: {
      'src/ui/Button.tsx': 'export function Button() { return null }',
      'src/ui/Card/index.tsx': 'export function Card() { return null }',
      'src/ui/Button.test.tsx': '',
      'src/ui/helpers.ts': '',
      '.eslintrc.json': '{}',
    },
  });
  const res = detect(dir);
  assert.equal(res.kind, 'react-vite');
  assert.equal(res.typescript.strict, true);
  assert.equal(res.stack.styling, 'tailwindcss-3');
  assert.equal(res.stack.routing, 'react-router-dom-6');
  assert.equal(res.stack.api, 'tanstack-query');
  assert.equal(res.paths.components, 'src/ui');
  assert.deepEqual(res.existingComponents.map((c) => c.name), ['Button', 'Card']);
  const lint = res.gaps.find((g) => g.group === 'lint');
  assert.equal(lint.keptExistingConfig, true, 'existing .eslintrc is kept');
  assert.deepEqual(lint.filesToCreate, []);
  assert.ok(res.gaps.find((g) => g.group === 'routing').missingDependencies[0].startsWith('react-router@'));
});

test('scaffold new: copies the whole template, renames _gitignore, never overwrites', (t) => {
  const dir = tempDir(t);
  fs.writeFileSync(path.join(dir, 'README.md'), 'MINE');
  fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules/\n');
  const res = runScript('scaffold.mjs', ['--target', dir, '--mode', 'new']);
  assert.equal(res.code, 0, JSON.stringify(res.json));
  assert.equal(fs.readFileSync(path.join(dir, 'README.md'), 'utf8'), 'MINE');
  assert.ok(res.json.skipped.includes('README.md'));
  assert.ok(!fs.existsSync(path.join(dir, '_gitignore')));
  const gitignore = fs.readFileSync(path.join(dir, '.gitignore'), 'utf8');
  assert.match(gitignore, /^node_modules\/$/m);
  assert.match(gitignore, /^\.figma-to-react\/$/m);
  assert.equal(gitignore.match(/^node_modules\/$/gm).length, 1, 'no duplicate lines appended');
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  assert.equal(pkg.name, path.basename(dir).toLowerCase());
  const expected = listTemplateFiles().filter((f) => !['README.md', '_gitignore'].includes(f));
  for (const f of expected) assert.ok(fs.existsSync(path.join(dir, f)), `missing ${f}`);

  const again = runScript('scaffold.mjs', ['--target', dir, '--mode', 'new']);
  assert.equal(again.code, 1, 'refuses once package.json exists');
});

test('scaffold new: dry run writes nothing; refuses inside the plugin', (t) => {
  const dir = tempDir(t);
  const res = runScript('scaffold.mjs', ['--target', dir, '--mode', 'new', '--dry-run']);
  assert.equal(res.code, 0);
  assert.ok(res.json.created.includes('package.json'));
  assert.deepEqual(fs.readdirSync(dir), []);
  const inside = runScript('scaffold.mjs', ['--target', path.join(ROOT, 'tmp-app'), '--mode', 'new']);
  assert.equal(inside.code, 1);
  assert.ok(!fs.existsSync(path.join(ROOT, 'tmp-app')));
});

test('scaffold merge: adds only chosen groups plus requirements, keeps existing files', (t) => {
  const dir = tempDir(t);
  makeReactViteProject(dir, { files: { 'src/store/index.ts': '// mine' } });
  const res = runScript('scaffold.mjs', ['--target', dir, '--mode', 'merge', '--groups', 'routing']);
  assert.equal(res.code, 0, JSON.stringify(res.json));
  assert.deepEqual(res.json.groups, ['api', 'state', 'routing']);
  assert.equal(fs.readFileSync(path.join(dir, 'src/store/index.ts'), 'utf8'), '// mine');
  assert.ok(res.json.skipped.includes('src/store/index.ts'));
  assert.ok(fs.existsSync(path.join(dir, 'src/routes/ProtectedRoute.tsx')));
  assert.ok(!fs.existsSync(path.join(dir, 'src/pages/HomePage')), 'placeholder pages are not merged');
  assert.ok(res.json.dependencies.some((d) => d.startsWith('react-router@')));
  assert.ok(res.json.manualSteps.some((s) => s.group === 'state'));
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  assert.equal(pkg.dependencies['react-router'], undefined, 'package.json is never edited');
});

test('init-state: creates valid state, is idempotent, refuses to overwrite invalid state', (t) => {
  const dir = tempDir(t);
  makeReactViteProject(dir);
  fs.writeFileSync(path.join(dir, '.gitignore'), 'dist');
  const first = runScript('init-state.mjs', ['--dir', dir, '--mode', 'adopted', '--paths', '{"components":"src/ui"}']);
  assert.equal(first.code, 0, JSON.stringify(first.json));
  assert.equal(first.json.config.status, 'created');
  assert.equal(first.json.gitignore, 'added');
  const config = JSON.parse(fs.readFileSync(path.join(dir, '.figma-to-react/config.json'), 'utf8'));
  assert.equal(config.paths.components, 'src/ui');
  assert.equal(config.source, null);
  assert.equal(config.project.mode, 'adopted');
  for (const sub of ['screenshots', 'reports', 'cache']) assert.ok(fs.existsSync(path.join(dir, '.figma-to-react', sub)));

  const second = runScript('init-state.mjs', ['--dir', dir, '--mode', 'adopted']);
  assert.equal(second.json.config.status, 'kept');
  assert.equal(second.json.gitignore, 'present');
  assert.equal(fs.readFileSync(path.join(dir, '.gitignore'), 'utf8').match(/\.figma-to-react\//g).length, 1);

  const progressFile = path.join(dir, '.figma-to-react/progress.json');
  fs.writeFileSync(progressFile, '{"schemaVersion":1}');
  const configBefore = fs.readFileSync(path.join(dir, '.figma-to-react/config.json'), 'utf8');
  const third = runScript('init-state.mjs', ['--dir', dir, '--mode', 'adopted']);
  assert.equal(third.code, 1);
  assert.equal(fs.readFileSync(progressFile, 'utf8'), '{"schemaVersion":1}');
  assert.equal(fs.readFileSync(path.join(dir, '.figma-to-react/config.json'), 'utf8'), configBefore);
});
