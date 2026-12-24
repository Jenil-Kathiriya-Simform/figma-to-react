# Extraction draft format

One draft per chunk, written to the `draftFile` path that `draft.mjs context` returns, then checked with `draft.mjs commit`. The schema is `schemas/internal/extraction-draft.schema.json`; the commit step lists every error.

Record facts, not code. Don't paste the reference code or raw response into the draft.

## Top level

| Field | Required | Notes |
| --- | --- | --- |
| `schemaVersion` | yes | `1` |
| `chunkId` | yes | The chunk id you were given |
| `ref` | yes | The chunk's node id, e.g. `12:345` |
| `page` | yes | Object for screen and section chunks; `null` for library chunks |
| `components` | yes | Reusable UI parts seen in the chunk (may be empty) |
| `assets` | yes | Icons, images, illustrations, logos (may be empty) |
| `openQuestions` | yes | Up to 10 questions only a person can answer (may be empty) |
| `notes` | no | Anything a developer should know, e.g. "reference code was truncated" |

## `page`

Only what this chunk shows. For a section chunk, describe only that section; the merge step combines sections of the same frame.

- `title`: the human page title (e.g. "Sign in"), from visible headings.
- `routeHint`: a route if the design implies one (`/login`, `/settings/profile`). Lowercase, starts with `/`.
- `access`: `{ "value": "public" | "guest" | "protected", "confidence": "high" | "low", "reason": "..." }`. `guest` = only signed-out users (sign in, sign up, forgot password). `protected` = signed-in users only. Use `low` when unsure.
- `sections`: top to bottom, `{ name, role?, ref?, bbox?, components: [component names] }`. `role` is one of header, nav, hero, main, form, list, grid, aside, footer, dialog, other.
- `forms`: `{ name, submitLabel?, action?, fields: [{ name?, label, type, required, placeholder?, validation?, options?, helpText? }] }`. Field `type`: text, email, password, number, tel, url, search, date, time, textarea, select, checkbox, radio, switch, file, otp, other. `validation` may have minLength, maxLength, min, max, pattern, format (email, url, phone, date) and matches (another field's name). Mark `required` from asterisks or "(optional)" labels; if unclear, `true` for the main fields.
- `modals`: dialogs shown in the chunk, `{ name, trigger?, ref? }`.
- `states`: `{ loading?, empty?, error? }` true when this chunk shows that state.
- `dataNeeds`: data the page reads or sends, `{ name (camelCase), kind: "query" | "mutation", description?, fields? }`.
- `links`: where interactive elements go, `{ to, trigger: { kind, label }, confidence? }`. `to` is the target screen's name as it appears in the design (e.g. "Dashboard"), a route, or an external `https://` URL. `kind`: link, button, menu, submit, back, logo, other.
- `menus`: navigation menus, `{ name, placement?, items: [{ label, to }] }`.

## `components`

One entry per distinct component, even if it appears many times.

- `name`: as in the design: `Button/Primary`, `Input, State=Error`, `Stat Card`. Reuse names from `knownComponents` for the same thing.
- `level`: atom (button, input, icon, badge), molecule (form field with label, card, search bar), organism (header, sidebar, form, table), template (page layout).
- `ref`: the main component node if known, otherwise an instance.
- `variants`: variant labels seen, e.g. `Size=Large`.
- `props`: `{ name (camelCase), type, required, values?, default?, description? }`. `type`: string, number, boolean, enum (give `values`), node (children or slot content), callback, icon, image, other.
- `variantProps`: names of props that pick a visual variant.
- `states`: of default, hover, focus, focus-visible, active, pressed, disabled, loading, error, success, selected, checked, open, empty, readonly.
- `slots`: named areas for custom content (camelCase).
- `uses`: names of child components.
- `tokens`: design tokens used, as `<kind>:<name>`. Kind: color, typography, spacing, radius, shadow. Name: the Figma variable name, lowercase, groups separated by `/`, other characters as `-`. Example: `var(--Text/Primary, #111827)` → `color:text/primary`; a text style "Heading/H1" → `typography:heading/h1`. Skip raw values that have no variable.
- `assets`: names of assets the component shows.

## `assets`

`{ name, kind: icon | image | illustration | logo | background, format?: svg | png | jpg | webp | gif | unknown, ref?, width?, height?, alt? }`. `alt` is the text alternative a screen reader should hear; `""` for decorative images.

## Example (section of a sign-in screen)

```json
{
  "schemaVersion": 1,
  "chunkId": "login-desktop",
  "ref": "12:345",
  "page": {
    "title": "Sign in",
    "routeHint": "/login",
    "access": { "value": "guest", "confidence": "high", "reason": "Sign-in form" },
    "sections": [
      { "name": "Login Card", "role": "form", "ref": "12:350", "components": ["Input, State=Default", "Button/Primary"] }
    ],
    "forms": [
      {
        "name": "Sign in",
        "submitLabel": "Sign in",
        "fields": [
          { "label": "Email", "type": "email", "required": true, "validation": { "format": "email" } },
          { "label": "Password", "type": "password", "required": true, "validation": { "minLength": 8 } }
        ]
      }
    ],
    "states": { "error": false },
    "dataNeeds": [{ "name": "login", "kind": "mutation", "fields": ["email", "password"] }],
    "links": [{ "to": "Dashboard", "trigger": { "kind": "submit", "label": "Sign in" } }]
  },
  "components": [
    {
      "name": "Input, State=Default",
      "level": "atom",
      "ref": "12:353",
      "props": [
        { "name": "label", "type": "string", "required": true },
        { "name": "type", "type": "enum", "values": ["text", "email", "password"], "required": false, "default": "text" }
      ],
      "states": ["default", "focus", "error", "disabled"],
      "tokens": ["color:border/default", "radius:radius/md"]
    },
    { "name": "Button/Primary", "level": "atom", "ref": "12:357", "props": [{ "name": "children", "type": "node", "required": true }] }
  ],
  "assets": [],
  "openQuestions": []
}
```
