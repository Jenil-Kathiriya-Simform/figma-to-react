import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  classifyVariable, normalizeColor, parseEffectValue, parseFigmaUrl, parseFontValue, parseMetadataXml,
  scanDesignCode, screenBaseName, slugify, subtreeHash, pascalCase, nodeKey,
} from '../scripts/lib/figma.mjs';
import { fixture, runScript } from './helpers.mjs';

test('parses design, file and branch links and converts node ids', () => {
  assert.deepEqual(parseFigmaUrl('https://www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv/My-App?node-id=12-345&t=abc'), {
    fileKey: 'AbCdEfGhIjKlMnOpQrStUv', nodeId: '12:345', kind: 'design', fileName: 'My-App',
  });
  assert.equal(parseFigmaUrl('https://figma.com/file/AbCdEfGhIjKlMnOpQrStUv/x?node-id=1%3A2').nodeId, '1:2');
  const branch = parseFigmaUrl('https://www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv/branch/ZyXwVuTsRqPoNmLkJiHgFe/App?node-id=3-4');
  assert.equal(branch.fileKey, 'ZyXwVuTsRqPoNmLkJiHgFe');
  assert.equal(branch.fileName, 'App');
  assert.equal(parseFigmaUrl('https://www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv/App').nodeId, null);
});

test('rejects links that are not Figma Design frames', () => {
  for (const [url, re] of [
    ['https://www.figma.com/board/AbCdEfGhIjKlMnOpQrStUv/x', /FigJam/],
    ['https://www.figma.com/slides/AbCdEfGhIjKlMnOpQrStUv/x', /Slides/],
    ['https://www.figma.com/make/AbCdEfGhIjKlMnOpQrStUv/x', /Make/],
    ['https://www.figma.com/proto/AbCdEfGhIjKlMnOpQrStUv/x', /prototype/],
    ['https://evil.example.com/design/AbCdEfGhIjKlMnOpQrStUv/x', /Not a Figma link/],
    ['https://www.figma.com/design/short/x', /file key/],
    ['https://www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv/x?node-id=abc', /not valid/],
    ['not a url', /valid URL/],
  ]) {
    assert.throws(() => parseFigmaUrl(url), re, url);
  }
});

test('parse-url script requires a node-id', () => {
  const ok = runScript('extract/parse-url.mjs', ['--url', 'https://www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv/App?node-id=1-2']);
  assert.equal(ok.code, 0);
  assert.equal(ok.json.nodeId, '1:2');
  const missing = runScript('extract/parse-url.mjs', ['--url', 'https://www.figma.com/design/AbCdEfGhIjKlMnOpQrStUv/App']);
  assert.equal(missing.code, 1);
  assert.match(missing.json.error, /Copy link to selection/);
});

test('parses metadata XML tolerantly, with entities and a text preamble', () => {
  const roots = parseMetadataXml(fixture('metadata-page.xml'));
  assert.equal(roots.length, 1);
  assert.equal(roots[0].type, 'canvas');
  assert.equal(roots[0].name, 'App & Screens');
  const login = roots[0].children[0];
  assert.deepEqual([login.id, login.width, login.height], ['12:345', 1440, 1024]);
  const single = parseMetadataXml(fixture('metadata-login.xml'))[0];
  const text = single.children[1].children.at(-1);
  assert.equal(text.name, "Don't have an account? Sign up");
  assert.deepEqual(parseMetadataXml('no xml here'), []);
});

test('subtree hashes change with structure and geometry only', () => {
  const xml = fixture('metadata-login.xml');
  const a = subtreeHash(parseMetadataXml(xml)[0]);
  assert.equal(a, subtreeHash(parseMetadataXml(xml)[0]));
  assert.match(a, /^[0-9a-f]{16}$/);
  assert.notEqual(a, subtreeHash(parseMetadataXml(xml.replace('width="336" height="40"', 'width="336" height="48"'))[0]));
});

test('parses Font, Effect and color variable values', () => {
  assert.deepEqual(parseFontValue('Font(family: "Inter", style: Semi Bold, size: 20, lineHeight: 150%, letterSpacing: -2%)'), {
    fontFamily: 'Inter', fontWeight: 600, fontStyle: 'normal', fontSize: 20, lineHeight: 30, letterSpacing: -0.4,
  });
  assert.equal(parseFontValue('Font(family: "Inter", style: Italic, size: 12)').fontStyle, 'italic');
  assert.equal(parseFontValue('Font(style: Bold)'), null);
  assert.deepEqual(parseEffectValue('Effect(type: DROP_SHADOW, color: #0000001A, offset: (0, 4), radius: 12, spread: 0)'), {
    type: 'drop', x: 0, y: 4, blur: 12, spread: 0, color: '#0000001a',
  });
  assert.equal(parseEffectValue('Effect(type: LAYER_BLUR, radius: 4)'), null);
  assert.equal(normalizeColor('#ABC'), '#aabbcc');
  assert.equal(normalizeColor('#112233FF'), '#112233');
  assert.equal(normalizeColor('rgba(0, 0, 0, 0.5)'), '#00000080');
  assert.equal(normalizeColor('blue'), null);
});

test('classifies variables by value and name', () => {
  assert.equal(classifyVariable('Primary/500', '#3B82F6').kind, 'color');
  assert.equal(classifyVariable('Heading/H1', 'Font(family: "Inter", style: Bold, size: 32)').kind, 'typography');
  assert.equal(classifyVariable('Spacing/4', '16').kind, 'spacing');
  assert.equal(classifyVariable('Radius/MD', '8').kind, 'radius');
  assert.equal(classifyVariable('Opacity', '0.5').kind, 'other');
});

test('scans reference code for raw values and CSS variable fallbacks', () => {
  const scan = scanDesignCode(fixture('design-context-login.txt'));
  assert.ok(scan.variables.some((v) => v.name === 'primary/500' && v.fallback === '#3b82f6'));
  assert.ok(scan.variables.some((v) => v.name === 'radius/md' && v.fallback === '8px'));
  assert.ok(scan.colors.some((c) => c.value === '#374151'));
  assert.ok(scan.fontSizes.includes(32));
  assert.deepEqual(scan.shadows[0], [{ type: 'drop', x: 0, y: 4, blur: 12, spread: 0, color: '#0000001a' }]);
});

test('names: screen base names, slugs, PascalCase and node keys', () => {
  assert.equal(screenBaseName('Login - Desktop'), 'Login');
  assert.equal(screenBaseName('Login / Mobile 375'), 'Login');
  assert.equal(screenBaseName('Dashboard (Dark)'), 'Dashboard');
  assert.equal(screenBaseName('Login - Error'), 'Login - Error');
  assert.equal(slugify('Primary Stat Card'), 'primary-stat-card');
  assert.equal(slugify('ÜberFlow!'), 'uber-flow');
  assert.equal(pascalCase('stat card'), 'StatCard');
  assert.equal(pascalCase('404 page'), 'C404Page');
  assert.equal(nodeKey('I1:2;3:4'), 'i1-2_3-4');
});
