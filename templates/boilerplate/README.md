# App

React + TypeScript + Vite app scaffolded by the `figma-to-react` Claude Code plugin.

## Scripts

| Command                     | What it does                                                                  |
| --------------------------- | ----------------------------------------------------------------------------- |
| `npm run dev`               | Start the dev server                                                          |
| `npm run build`             | Type-check and build for production                                           |
| `npm run preview`           | Serve the production build                                                    |
| `npm run check`             | Type-check, lint, format check and production build (must pass before review) |
| `npm run lint` / `lint:fix` | ESLint (zero warnings allowed)                                                |
| `npm run format`            | Prettier                                                                      |
| `npm run test:e2e`          | Playwright tests (first run: `npx playwright install`)                        |

## Structure

```
src/
├── components/   atoms/ molecules/ organisms/ templates/ (from the design), common/ (app infrastructure)
├── pages/        one folder per page
├── routes/       paths.ts, routeConfig.ts (public / guest / protected), guards
├── store/        Redux Toolkit: shared app state only (session, theme)
├── services/     RTK Query API layer; components import hooks from here
├── mocks/        typed mock API used while VITE_USE_MOCKS=true
├── hooks/        shared hooks
├── types/        shared types
├── styles/       tokens.css (generated from the design), fonts.css
└── config/       typed environment variables
```

## Conventions

- Colors, spacing and type come from design tokens in `src/styles/tokens.css`. Lint rejects arbitrary
  Tailwind values for these and raw color literals.
- Form and popup state stays local to components (react-hook-form + zod for forms).
- Every page renders `<PageMeta>` with a title and description, and exactly one `<h1>`.
- `data-source-id` attributes link page sections to design nodes for validation. They are removed from
  production builds automatically.
- Mock data lives behind the API layer and is opt-in: `.env.development` sets `VITE_USE_MOCKS=true` for
  `npm run dev`. Production builds call `VITE_API_BASE_URL` and don't include the mock code unless
  `VITE_USE_MOCKS=true` is set for that build.
