# figma-to-react

A Claude Code plugin that turns a Figma design into a React + TypeScript + Vite + Tailwind app: extract the design once, build components and pages step by step, and validate them against the design.

> Status: `init`, `extract` and `overview` are available; extraction is tested against recorded-style fixtures and not yet against a live Figma file. The build and validate commands are stubs. Full documentation (setup, commands, workflow, limits, troubleshooting) comes later.

## Requirements

- Claude Code
- Node.js 20.19+ (22 LTS recommended) and npm
- A connected Figma MCP server (needed from `extract` onward; not bundled with this plugin)

## Try it locally

Generated apps must live **outside** this repository.

```bash
mkdir -p ~/figma-to-react-sandbox/my-app && cd ~/figma-to-react-sandbox/my-app
claude --plugin-dir /path/to/figma-to-react
```

Then in Claude Code:

```
/figma-to-react:init
```

## Commands

| Command | Status |
| --- | --- |
| `/figma-to-react:init [dir]` | Available |
| `/figma-to-react:extract <figma-url> \| --refresh [node]` | Available (fixture-tested) |
| `/figma-to-react:overview` | Available |
| `/figma-to-react:build-components [name\|all]` | Phase 3 |
| `/figma-to-react:build-page <page>` | Phase 4 |
| `/figma-to-react:status` | Phase 4 |
| `/figma-to-react:validate <page\|all>` | Phase 5 |

## Extracting a design

1. Connect Figma (once): claude.ai Settings > Connectors > Figma, or `claude mcp add --transport http figma https://mcp.figma.com/mcp` and then `/mcp` to sign in. The plugin doesn't bundle a Figma server and never handles Figma tokens.
2. In Figma, right-click the page or frame to build and choose **Copy link to selection** (the link must contain `node-id`).
3. Start Claude Code **in the app folder** and run `/figma-to-react:extract <link>`.

What happens:

- The command reads the outline of the linked node, plans the work (screens grouped into pages across breakpoints and themes, component libraries, large frames split into sections) and shows how many Figma calls it needs, for **full** and **lean** modes. Nothing more is fetched until you confirm.
- Figma responses are saved by a plugin hook to `.figma-to-react/cache/raw/` and never fetched twice. The hook is active only while an extract command holds a lock for that exact session and file; the lock expires after 3 hours and is removed when the command finishes, when the session ends, and when any new session starts.
- One `figma-extractor` agent per chunk turns the design into a short validated draft. The scripts then build `tokens.json`, `components.json` and `pages.json` and ask about anything unclear (page access, states, merges, links).
- If the Figma rate limit is reached, the command stops cleanly; rerun it later to resume.
- `--refresh` re-reads the design and marks components and pages built from changed parts as `outdated` in `progress.json`. `--refresh <node-id>` re-fetches only that node.

Review the result with `/figma-to-react:overview`, which writes `.figma-to-react/reports/overview.html` (no scripts, no network).

**Figma quota.** A View or Collab seat on a Starter plan allows about 20 Figma calls per month; Dev and Full seats allow far more. A single frame takes about 4 calls (outline, variables, reference code, screenshot). Use lean mode or a smaller link when the estimate is too high.

## Corporate networks and TLS certificates

On networks that inspect HTTPS traffic through a proxy, downloads can fail with errors such as `UNABLE_TO_GET_ISSUER_CERT_LOCALLY` or `SELF_SIGNED_CERT_IN_CHAIN`. This affects `npm install`, screenshot downloads during `extract`, the font check, and the Playwright browser download that `validate` needs.

Fix it by trusting your organization's root certificate. Ask IT for the CA file in PEM format, then:

```bash
# Node-based tools (Playwright browser download, scripts)
export NODE_EXTRA_CA_CERTS=/path/to/company-root-ca.pem
# npm
npm config set cafile /path/to/company-root-ca.pem

npx playwright install chromium
```

Add the `export` line to your shell profile (`~/.bashrc`, `~/.zshrc`) to make it permanent.

**Never disable TLS verification** (`NODE_TLS_REJECT_UNAUTHORIZED=0`, `npm config set strict-ssl false`). That exposes every download, including your dependencies, to tampering. The plugin never does it either.

## Development

```bash
claude plugin validate . --strict                        # manifest, skills, agents
node --test 'tests/*.test.mjs'                           # unit tests: no network, no Figma calls
F2R_INTEGRATION=1 node --test 'tests/integration/*.test.mjs'   # boilerplate build guarantees (needs npm registry, ~1 min)
```

Repository layout: `.claude-plugin/plugin.json` (manifest), `skills/` (commands), `agents/` (subagents), `hooks/hooks.json` (response capture and lock cleanup), `scripts/` (deterministic Node scripts, no dependencies), `schemas/` (JSON schemas for the app's `.figma-to-react/` state; `schemas/internal/` for the extraction cache), `templates/boilerplate/` (starter app), `tests/` (fixtures in `tests/fixtures/figma/`).
