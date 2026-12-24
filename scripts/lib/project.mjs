// Project detection and boilerplate metadata shared by detect-project, scaffold
// and init-state. Pure filesystem reads: never modifies the target.
import fs from 'node:fs';
import path from 'node:path';
import { PLUGIN_ROOT, STATE_DIR } from './state-io.mjs';

export const TEMPLATE_DIR = path.join(PLUGIN_ROOT, 'templates', 'boilerplate');
export const TEMPLATE_RENAMES = { _gitignore: '.gitignore' };
const TEMPLATE_IGNORE = new Set(['node_modules', 'dist', 'test-results', 'playwright-report', 'blob-report']);

/** Entries that don't make a folder "non-empty" for scaffolding purposes. */
const IGNORABLE_ENTRIES = new Set([
  '.git', '.gitignore', '.gitattributes', '.editorconfig', '.github', '.idea', '.vscode', '.DS_Store',
  'README.md', 'README', 'readme.md', 'LICENSE', 'LICENSE.md', 'LICENSE.txt',
]);

export const DEFAULT_VIEWPORTS = { mobile: 390, tablet: 768, desktop: 1440 };

const PATH_CANDIDATES = {
  src: ['src'],
  components: ['src/components', 'src/ui', 'src/shared/components', 'src/common/components'],
  pages: ['src/pages', 'src/views', 'src/screens'],
  routes: ['src/routes', 'src/router', 'src/routing'],
  store: ['src/store', 'src/redux', 'src/state', 'src/app/store'],
  services: ['src/services', 'src/api', 'src/lib/api'],
  hooks: ['src/hooks'],
  types: ['src/types', 'src/@types'],
  styles: ['src/styles', 'src/css'],
  mocks: ['src/mocks'],
  assets: ['src/assets'],
};

/**
 * Boilerplate pieces an existing project can adopt. Files are template paths;
 * a file is only ever created when it doesn't exist. skipIfExists globs suppress
 * a group's files when the project already has an equivalent config.
 */
export const TEMPLATE_GROUPS = {
  tailwind: {
    description: 'Tailwind CSS v4 with design tokens (src/styles/tokens.css, fonts.css)',
    dependencies: ['tailwindcss', '@tailwindcss/vite'],
    devDependencies: true,
    files: ['src/styles/tokens.css', 'src/styles/fonts.css'],
    manualSteps: [
      "Add tailwindcss() from '@tailwindcss/vite' to the plugins array in vite.config.ts",
      "Add @import 'tailwindcss'; @import './styles/tokens.css'; @import './styles/fonts.css'; to the global stylesheet",
    ],
  },
  api: {
    description: 'RTK Query API layer with typed mock data (src/services, src/mocks, src/config/env.ts)',
    dependencies: ['@reduxjs/toolkit', 'react-redux'],
    files: [
      'src/services/baseApi.ts', 'src/services/authApi.ts', 'src/mocks/mockBaseQuery.ts', 'src/mocks/handlers.ts',
      'src/mocks/data/users.ts', 'src/config/env.ts', 'src/types/auth.ts', '.env.example',
    ],
    requires: ['state'],
    manualSteps: ['Add the VITE_* variable typings from the boilerplate src/vite-env.d.ts to your env declarations'],
  },
  state: {
    description: 'Redux Toolkit store for shared app state only: session and theme (src/store, src/hooks)',
    dependencies: ['@reduxjs/toolkit', 'react-redux'],
    files: [
      'src/store/index.ts', 'src/store/hooks.ts', 'src/store/persistence.ts', 'src/store/slices/authSlice.ts',
      'src/store/slices/themeSlice.ts', 'src/hooks/useApplyTheme.ts', 'src/hooks/useAuth.ts',
    ],
    requires: ['api'],
    manualSteps: ['Wrap the app in <Provider store={store}> (import { store } from src/store)'],
  },
  routing: {
    description: 'React Router with public, guest and protected routes (src/routes, components/common)',
    dependencies: ['react-router'],
    files: [
      'src/routes/paths.ts', 'src/routes/lazyPage.ts', 'src/routes/routeConfig.ts', 'src/routes/router.tsx',
      'src/routes/ProtectedRoute.tsx', 'src/routes/GuestRoute.tsx', 'src/routes/RootLayout.tsx',
      'src/components/common/PageMeta.tsx', 'src/components/common/PageLoader.tsx',
      'src/components/common/RouteError.tsx', 'src/pages/NotFoundPage/NotFoundPage.tsx', 'src/pages/NotFoundPage/index.ts',
    ],
    requires: ['state'],
    manualSteps: ['Render <RouterProvider router={router} /> from src/routes/router.tsx, or register the routes in your existing router'],
  },
  forms: {
    description: 'react-hook-form + zod for local form state and validation',
    dependencies: ['react-hook-form', 'zod', '@hookform/resolvers'],
    files: [],
  },
  components: {
    description: 'Atomic component folders (atoms, molecules, organisms, templates)',
    dependencies: [],
    files: [
      'src/components/atoms/.gitkeep', 'src/components/molecules/.gitkeep',
      'src/components/organisms/.gitkeep', 'src/components/templates/.gitkeep',
    ],
  },
  'source-ids': {
    description: 'Vite plugin that strips data-source-id attributes from production builds',
    dependencies: [],
    files: ['vite-plugins/strip-source-ids.ts'],
    manualSteps: ["Add stripSourceIds() from './vite-plugins/strip-source-ids.ts' as the first entry of plugins in vite.config.ts"],
  },
  lint: {
    description: 'ESLint (strict type-checked, React hooks, a11y) with design-token rules',
    dependencies: [
      'eslint', '@eslint/js', 'typescript-eslint', 'eslint-plugin-react-hooks', 'eslint-plugin-react-refresh',
      'eslint-plugin-jsx-a11y-x', 'eslint-config-prettier', 'globals',
    ],
    devDependencies: true,
    files: ['eslint.config.js', 'eslint-rules/design-tokens.js'],
    skipIfExists: ['eslint.config.js', 'eslint.config.mjs', 'eslint.config.cjs', 'eslint.config.ts', '.eslintrc', '.eslintrc.js', '.eslintrc.cjs', '.eslintrc.json', '.eslintrc.yml', '.eslintrc.yaml'],
    manualSteps: ['If you keep your own ESLint config, add the rules from eslint-rules/design-tokens.js to it'],
  },
  format: {
    description: 'Prettier with the Tailwind class-sorting plugin',
    dependencies: ['prettier', 'prettier-plugin-tailwindcss'],
    devDependencies: true,
    files: ['.prettierrc.json', '.prettierignore'],
    skipIfExists: ['.prettierrc', '.prettierrc.json', '.prettierrc.js', '.prettierrc.cjs', '.prettierrc.mjs', '.prettierrc.yml', '.prettierrc.yaml', 'prettier.config.js', 'prettier.config.mjs', 'prettier.config.cjs'],
  },
  e2e: {
    description: 'Playwright with axe accessibility checks',
    dependencies: ['@playwright/test', '@axe-core/playwright'],
    devDependencies: true,
    files: ['playwright.config.ts', 'e2e/smoke.spec.ts'],
    skipIfExists: ['playwright.config.ts', 'playwright.config.js', 'playwright.config.mjs'],
  },
};

export function readTemplatePackage() {
  return JSON.parse(fs.readFileSync(path.join(TEMPLATE_DIR, 'package.json'), 'utf8'));
}

export function readPluginVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(PLUGIN_ROOT, '.claude-plugin', 'plugin.json'), 'utf8')).version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

/** True when target is the plugin root or inside it. */
export function isInsidePlugin(target) {
  const rel = path.relative(PLUGIN_ROOT, path.resolve(target));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Strips // and /* *\/ comments and trailing commas so tsconfig-style JSONC parses. */
export function parseJsonc(text) {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    const next = text[i + 1];
    if (inString) {
      out += c;
      if (c === '\\') {
        out += next ?? '';
        i += 1;
      } else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
      out += c;
    } else if (c === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i += 1;
      out += '\n';
    } else if (c === '/' && next === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i += 1;
      i += 1;
    } else out += c;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'));
}

function readJsonSafe(file, { jsonc = false } = {}) {
  try {
    const text = fs.readFileSync(file, 'utf8');
    return jsonc ? parseJsonc(text) : JSON.parse(text);
  } catch {
    return null;
  }
}

function majorOf(range) {
  const m = /(\d+)/.exec(String(range ?? ''));
  return m ? Number(m[1]) : null;
}

function exists(dir, rel) {
  return fs.existsSync(path.join(dir, rel));
}

export function detectPackageManager(dir, pkg) {
  const declared = /^(npm|pnpm|yarn|bun)@/.exec(pkg?.packageManager ?? '');
  if (declared) return declared[1];
  if (exists(dir, 'pnpm-lock.yaml')) return 'pnpm';
  if (exists(dir, 'yarn.lock')) return 'yarn';
  if (exists(dir, 'bun.lockb') || exists(dir, 'bun.lock')) return 'bun';
  return 'npm';
}

function detectFramework(deps) {
  if (deps.next) return { name: 'next', supported: false, reason: 'Next.js support is planned for a later release.' };
  if (deps['@react-router/dev'] || deps['@remix-run/react']) {
    return { name: 'react-router-framework', supported: false, reason: 'React Router framework mode / Remix is not supported yet; use a Vite SPA.' };
  }
  if (deps.vue || deps.nuxt) return { name: 'vue', supported: false, reason: 'Only React projects are supported.' };
  if (deps['@angular/core']) return { name: 'angular', supported: false, reason: 'Only React projects are supported.' };
  if (deps.svelte) return { name: 'svelte', supported: false, reason: 'Only React projects are supported.' };
  if (deps['solid-js']) return { name: 'solid', supported: false, reason: 'Only React projects are supported.' };
  if (deps['react-native'] || deps.expo) return { name: 'react-native', supported: false, reason: 'React Native is not supported.' };
  if (!deps.react) return { name: 'unknown', supported: false, reason: 'No React dependency found in package.json.' };
  if (deps['react-scripts']) {
    return { name: 'create-react-app', supported: false, reason: 'Create React App is deprecated; migrate the project to Vite first.' };
  }
  if (!deps.vite) return { name: 'react-other', supported: false, reason: 'Only React projects built with Vite are supported.' };
  return { name: 'react-vite', supported: true, react: majorOf(deps.react), vite: majorOf(deps.vite) };
}

function detectStack(dir, deps) {
  const tailwind = majorOf(deps.tailwindcss) ?? (deps['@tailwindcss/vite'] ? 4 : null);
  let styling = null;
  if (tailwind) styling = `tailwindcss-${tailwind}`;
  else if (deps['styled-components']) styling = 'styled-components';
  else if (deps['@emotion/react']) styling = 'emotion';
  else if (deps.sass) styling = 'sass';

  const routerPkg = deps['react-router'] ? 'react-router' : deps['react-router-dom'] ? 'react-router-dom' : null;
  let routing = null;
  if (routerPkg) routing = `${routerPkg}-${majorOf(deps[routerPkg])}`;
  else if (deps['@tanstack/react-router']) routing = '@tanstack/react-router';

  let state = null;
  if (deps['@reduxjs/toolkit']) state = 'redux-toolkit';
  else if (deps.redux) state = 'redux';
  else if (deps.zustand) state = 'zustand';
  else if (deps.mobx) state = 'mobx';
  else if (deps.jotai) state = 'jotai';

  let api = null;
  if (deps['@reduxjs/toolkit']) api = 'rtk-query';
  else if (deps['@tanstack/react-query']) api = 'tanstack-query';
  else if (deps.swr) api = 'swr';
  else if (deps.axios) api = 'axios';

  let forms = null;
  if (deps['react-hook-form']) forms = deps.zod ? 'react-hook-form+zod' : 'react-hook-form';
  else if (deps.formik) forms = 'formik';

  const hasEslintConfig = TEMPLATE_GROUPS.lint.skipIfExists.some((f) => exists(dir, f));
  const biome = Boolean(deps['@biomejs/biome']) || exists(dir, 'biome.json');
  const lint = deps.eslint || hasEslintConfig ? 'eslint' : biome ? 'biome' : null;
  const hasPrettierConfig = TEMPLATE_GROUPS.format.skipIfExists.some((f) => exists(dir, f));
  const format = deps.prettier || hasPrettierConfig ? 'prettier' : biome ? 'biome' : null;

  let e2e = null;
  if (deps['@playwright/test']) e2e = 'playwright';
  else if (deps.cypress) e2e = 'cypress';

  return {
    language: deps.typescript ? 'typescript' : 'javascript',
    styling, state, api, routing, forms, lint, format, e2e,
  };
}

function detectTypeScript(dir, deps) {
  if (!deps.typescript) return { present: false, strict: false };
  const configs = ['tsconfig.app.json', 'tsconfig.json'].map((f) => readJsonSafe(path.join(dir, f), { jsonc: true }));
  const strict = configs.some((c) => c?.compilerOptions?.strict === true);
  return { present: true, strict };
}

export function suggestPaths(dir) {
  const paths = {};
  for (const [key, candidates] of Object.entries(PATH_CANDIDATES)) {
    paths[key] = candidates.find((c) => exists(dir, c)) ?? candidates[0];
  }
  paths.tokensCss = `${paths.styles}/tokens.css`;
  return paths;
}

const COMPONENT_FILE = /\.(tsx|jsx)$/;
const NOT_COMPONENT = /\.(test|spec|stories|story)\.(tsx|jsx)$/;

export function scanComponents(dir, componentsRel, limit = 1000) {
  const root = path.join(dir, componentsRel);
  const found = [];
  if (!fs.existsSync(root)) return { components: found, truncated: false };
  const stack = [root];
  while (stack.length && found.length < limit) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === '__tests__') continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (COMPONENT_FILE.test(entry.name) && !NOT_COMPONENT.test(entry.name)) {
        const base = entry.name.replace(COMPONENT_FILE, '');
        const name = base === 'index' ? path.basename(current) : base;
        if (/^[A-Z][A-Za-z0-9]*$/.test(name)) found.push({ name, file: path.relative(dir, full).split(path.sep).join('/') });
      }
    }
  }
  found.sort((a, b) => a.file.localeCompare(b.file));
  return { components: found, truncated: stack.length > 0 };
}

function groupIsSatisfied(dir, group, deps) {
  const def = TEMPLATE_GROUPS[group];
  const depsOk = def.dependencies.every((d) => deps[d]);
  if (def.skipIfExists?.some((f) => exists(dir, f))) return depsOk;
  const filesOk = def.files.every((f) => exists(dir, TEMPLATE_RENAMES[f] ?? f));
  return depsOk && filesOk;
}

/** Template groups a project lacks, with the deps and files each would add. */
export function computeGaps(dir, deps) {
  const versions = { ...readTemplatePackage().dependencies, ...readTemplatePackage().devDependencies };
  const gaps = [];
  for (const [group, def] of Object.entries(TEMPLATE_GROUPS)) {
    if (groupIsSatisfied(dir, group, deps)) continue;
    const blockedByConfig = def.skipIfExists?.some((f) => exists(dir, f)) ?? false;
    gaps.push({
      group,
      description: def.description,
      requires: def.requires ?? [],
      missingDependencies: def.dependencies.filter((d) => !deps[d]).map((d) => `${d}@${versions[d]}`),
      dev: Boolean(def.devDependencies),
      filesToCreate: blockedByConfig ? [] : def.files.filter((f) => !exists(dir, TEMPLATE_RENAMES[f] ?? f)),
      keptExistingConfig: blockedByConfig,
      manualSteps: def.manualSteps ?? [],
    });
  }
  return gaps;
}

function listEntries(dir) {
  return fs.readdirSync(dir).filter((e) => !IGNORABLE_ENTRIES.has(e));
}

/** Full read-only analysis of a target folder. */
export function detectProject(target) {
  const dir = path.resolve(target);
  const base = { target: dir };

  if (isInsidePlugin(dir)) {
    return { ...base, kind: 'inside-plugin', reason: 'Apps must be generated outside the figma-to-react plugin folder.' };
  }
  if (!fs.existsSync(dir)) return { ...base, kind: 'missing' };
  if (!fs.statSync(dir).isDirectory()) return { ...base, kind: 'not-a-directory', reason: `${dir} is a file.` };

  const initialized = fs.existsSync(path.join(dir, STATE_DIR, 'config.json'));
  const pkg = readJsonSafe(path.join(dir, 'package.json'));

  if (!pkg) {
    if (fs.existsSync(path.join(dir, 'package.json'))) {
      return { ...base, kind: 'invalid-package-json', reason: 'package.json exists but is not valid JSON.' };
    }
    const entries = listEntries(dir).filter((e) => e !== STATE_DIR);
    return entries.length === 0 ? { ...base, kind: 'empty' } : { ...base, kind: 'non-project', entries: entries.slice(0, 50) };
  }

  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const framework = detectFramework(deps);
  const typescript = detectTypeScript(dir, deps);
  const paths = suggestPaths(dir);
  const { components, truncated } = scanComponents(dir, paths.components);
  const analysis = {
    ...base,
    packageName: pkg.name ?? path.basename(dir),
    packageManager: detectPackageManager(dir, pkg),
    framework,
    typescript,
    stack: detectStack(dir, deps),
    paths,
    existingComponents: components,
    existingComponentsTruncated: truncated,
  };

  if (!framework.supported) return { ...analysis, kind: 'unsupported', reason: framework.reason };
  if (!typescript.present) {
    return { ...analysis, kind: 'unsupported', reason: 'TypeScript is required; migrate the project to TypeScript first.' };
  }
  return { ...analysis, kind: initialized ? 'initialized' : 'react-vite', gaps: computeGaps(dir, deps) };
}

/** Template files (posix, template-relative) excluding build artefacts. */
export function listTemplateFiles(dir = TEMPLATE_DIR, rel = '') {
  const out = [];
  for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    if (TEMPLATE_IGNORE.has(entry.name)) continue;
    const r = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...listTemplateFiles(dir, r));
    else out.push(r);
  }
  return out.sort();
}

/** Expands groups with their `requires`, in a stable order. */
export function resolveGroups(groups) {
  const unknown = groups.filter((g) => !TEMPLATE_GROUPS[g]);
  if (unknown.length) throw new Error(`Unknown group(s): ${unknown.join(', ')}. Known: ${Object.keys(TEMPLATE_GROUPS).join(', ')}`);
  const out = new Set();
  const visit = (g) => {
    if (out.has(g)) return;
    out.add(g);
    for (const r of TEMPLATE_GROUPS[g].requires ?? []) visit(r);
  };
  groups.forEach(visit);
  return Object.keys(TEMPLATE_GROUPS).filter((g) => out.has(g));
}

/** npm-valid package name derived from a folder name. */
export function packageNameFor(dir) {
  const name = path
    .basename(path.resolve(dir))
    .toLowerCase()
    .replace(/[^a-z0-9._~-]+/g, '-')
    .replace(/^[._-]+|[-]+$/g, '')
    .slice(0, 214);
  return name || 'app';
}
