# figma-to-react

A Claude Code plugin that turns a Figma design into a React + TypeScript + Vite + Tailwind app: extract the design once, build components and pages step by step, and validate them against the design.

> Status: phase 1 of 6. `init` works; the other commands are stubs. Full documentation (setup, commands, workflow, limits, troubleshooting) arrives in phase 6.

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
| `/figma-to-react:extract <figma-url>` | Phase 2 |
| `/figma-to-react:overview` | Phase 2 |
| `/figma-to-react:build-components [name\|all]` | Phase 3 |
| `/figma-to-react:build-page <page>` | Phase 4 |
| `/figma-to-react:status` | Phase 4 |
| `/figma-to-react:validate <page\|all>` | Phase 5 |

## Development

```bash
claude plugin validate . --strict   # manifest, skills, agents
node --test 'tests/*.test.mjs'     # script unit tests (no network, no Figma calls)
```

Repository layout: `.claude-plugin/plugin.json` (manifest), `skills/` (commands), `scripts/` (deterministic Node scripts, no dependencies), `schemas/` (JSON schemas for the app's `.figma-to-react/` state), `templates/boilerplate/` (starter app), `tests/`.
