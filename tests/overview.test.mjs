import assert from 'node:assert/strict';
import { test } from 'node:test';
import { esc, renderOverview } from '../scripts/lib/overview.mjs';
import { runScript, setupApp } from './helpers.mjs';

const EVIL = '<script>alert(1)</script>"\'&';

test('overview escapes every design-derived string and loads nothing external', () => {
  const html = renderOverview({
    config: { project: { name: EVIL }, source: { system: 'figma', url: 'javascript:alert(1)', fileRef: 'k', rootRef: '1:2' } },
    tokens: {
      modes: ['light'],
      colors: [{ name: 'brand/500', values: { light: 'red;background:url(https://x)' }, inferred: false }],
      typography: [{ name: 'h1', role: 'h1', fontFamily: "Inter';}body{display:none", fontWeight: 700, fontSize: 32, lineHeight: 40, letterSpacing: 0, inferred: false }],
      spacing: [], radius: [], shadows: [], breakpoints: [], fonts: [],
    },
    components: { components: [{ id: 'x', name: 'X', level: 'atom', description: EVIL, props: [], variantProps: [], states: [], uses: [], tokens: [], assets: [], sourceRefs: [], usedIn: [] }], assets: [] },
    pages: {
      pages: [{
        id: 'login', name: 'Login', route: '/login', access: 'guest', title: EVIL, description: '',
        frames: [{ breakpoint: 'desktop', width: 1, height: 1, screenshot: '../../etc/passwd', sourceRef: '1:2' }],
        sections: [{ id: 's', name: EVIL, components: [] }], components: [], modals: [], forms: [],
        states: { loading: { designed: false }, empty: { designed: false }, error: { designed: true } },
        dataNeeds: [], missingBreakpoints: [], sourceRefs: [],
      }],
      navigation: { links: [], menus: [] },
    },
    progress: null,
    questions: [{ question: EVIL, options: [{ label: EVIL }] }],
  });
  assert.doesNotMatch(html, /<script/i);
  assert.ok(html.includes(esc(EVIL)));
  assert.doesNotMatch(html, /href="javascript:/);
  const styles = [...html.matchAll(/style="([^"]*)"/g)].map((m) => m[1]).join('\n');
  assert.doesNotMatch(styles, /url\(/, 'unsafe color values never reach a style attribute');
  assert.doesNotMatch(styles, /display:none|[{}]/, 'font family cannot break out of its declaration');
  assert.match(styles, /background:transparent/);
  assert.doesNotMatch(html, /etc\/passwd/);
  assert.doesNotMatch(html, /(?:src|href)="https?:/, 'no external resources or links to non-Figma hosts');
  assert.match(html, /default-src 'none'/);
});

test('overview script refuses when nothing was extracted', (t) => {
  const dir = setupApp(t);
  const res = runScript('overview.mjs', ['--dir', dir]);
  assert.equal(res.code, 1);
  assert.match(res.json.error, /Nothing has been extracted yet/);
});
