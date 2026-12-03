# Working in this repository

## Project context

Tab Dev is a Chrome Manifest V3 extension for creating, generating, saving, and
running JavaScript widgets on web pages. The active interface is the extension
popup (`index.html`), not a new-tab override. There is no backend in this repo.

The stack is JavaScript ES modules, React 19, Vite 7, Tailwind CSS 4, and
`@crxjs/vite-plugin`. Use npm and preserve `package-lock.json`. There is no
TypeScript, router, or state library. Focused tests use Node's built-in test runner.

## Commands and local development

| Task | Command / notes |
| --- | --- |
| Install locked dependencies | `npm ci` |
| Start development | `npm run dev` |
| Lint | `npm run lint` |
| Build without deployment copy | `npx vite build` |
| Preview built files | `npm run preview`; extension APIs still require an extension context |

On Windows PowerShell, use `npm.cmd` / `npx.cmd` if execution policy blocks the
corresponding `.ps1` shim. Do not change machine execution policy for this repo.

**Build side effect:** `npm run build` automatically runs `postbuild`, which uses
`xcopy` to overwrite files under `E:\code\newTabDev\`. Use `npx vite build` for
ordinary build verification to avoid this machine-specific external copy.
If esbuild config bundling fails on sandbox ancestor-directory access, use
`npx vite build --configLoader runner`.

For extension checks, load the generated `dist/` directory as an unpacked
extension in Chrome's extensions page with Developer mode enabled. Open the
popup while a normal HTTP(S) page is active. The app directly calls
`chrome.tabs`, `chrome.storage.local`, and `chrome.userScripts`; opening the
Vite page in a regular browser tab does not provide the required API context.
Check that user-script execution is available/enabled in the target browser;
the manifest's Chrome 120 minimum alone does not validate all API methods used.

## Where to make changes

| File / area | Responsibility |
| --- | --- |
| `manifest.json` | Extension metadata, permissions, popup, icons, and exposed editor resource |
| `vite.config.js` | React, Tailwind, and CRX manifest integration |
| `src/main.jsx` | Font imports, global CSS, React root, and StrictMode |
| `src/App.jsx` | Popup navigation, shared API refs, and edit state |
| `src/background.js` | Migration and registration restoration on extension install/update and browser startup |
| `src/components/mainContainer.jsx` | Shared popup layout and surface styles |
| `src/components/widget_manager.jsx` | Manager screen and builder entry point |
| `src/components/widget_list.jsx` | Storage loading, registration status, toggle/delete/edit operations |
| `src/components/widget.jsx` | Individual widget row and action controls |
| `src/components/build_widget.jsx` | Experimental widget chat, code editor, generation, save/apply, and editing |
| `src/components/widgetConversation.js` | Bounded generation context and code-response extraction |
| `src/components/widgetStorage.js` | Widget scopes, registration identity, storage, and lifecycle operations |
| `src/components/settings.jsx` | API configuration entry point |
| `src/components/use_api.jsx` | Provider/model/key form and API-key persistence |
| `src/components/providerConfig.js` | Provider identifiers, model lists, endpoints, and auth metadata |
| `src/components/apiAdapter.jsx` | Provider-specific requests and response extraction |
| `src/components/button.jsx`, `backBtn.jsx`, `settingsBtn.jsx`, `icons.jsx` | Shared controls and SVG icons |
| `src/index.css` | Tailwind import, class-based dark variant, and font theme |
| `src/App.css` | Currently empty; imported by App |

`landing.jsx` and `host.jsx` contain earlier onboarding/host-selection screens;
they are not imported by `App.jsx`. `editor.html` is an exposed
placeholder with no script entry. `src/lib/widgit_manager.js` is an unimported
legacy DOM implementation with unresolved globals; do not treat it as the active
widget manager. `src/components.zip` is an archive, not editable source.
`README.md` still contains the Vite template and is not product documentation.

## Runtime flow and data contracts

- App starts at `WidgetManager`; `changePopup("BuildWidget")` opens the builder.
  Settings and its API form use component-local visibility state.
- App keeps `apiKey`, `apiConfig`, and `isGuest` in refs. `apiConfig.current` is
  expected to contain `{ provider, model }`; guest mode initially equals `true`.
- All widgets use `chrome.storage.local["*://*/*"] = { [widgetName]: script }`
  and register for `*://*/*` (HTTP and HTTPS). Website/page scope selection is
  removed. The manager loads the same library regardless of the active tab.
- `migrateWidgets` scans all stored legacy URL/website maps, not just the active
  site. It moves them to the global library and broadens registrations. Name
  collisions get numbered suffixes so no saved source is overwritten.
- Migration runs on extension install/update, browser startup, and before popup
  lifecycle operations. It journals its plan at `tab_dev_global_migration_v1`
  before changing registrations and commits global source and cleared old maps
  together. Failures retain sources and the plan for an idempotent retry.
  Web Locks serialize migration across the popup and background worker.
- Registration IDs encode `[storageKey, widgetName]` with a `widget:` prefix.
  Legacy name-only registrations are recognized by both name and scope.
- `tab_dev_widget_enabled_v1` persists booleans keyed by registration ID.
  Migration enables legacy widgets without saved state; old releases did not
  persist enabled state, and Chrome clears registrations on extension updates.
  Explicitly disabled widgets stay disabled on future updates. The list still
  derives displayed enabled state from actual browser registrations.
- Edit navigation transfers `{ name, script, storageKey }` through
  `sessionStorage["edit_widget"]`. The builder reads it in a state initializer
  and removes it in its mount effect, retaining the edit under StrictMode.
- Apply executes code immediately in the active tab, registers it for subsequent
  matching page loads, and persists its source. Editing removes the
  old registration after registering/executing the replacement and removes old
  storage only after browser operations succeed.
  Unregistering does not remove DOM changes already executed;
  reload the target page when checking removal behavior.
- Guest generation POSTs `{ prompt }` to
  `http://localhost:3000/generate_script` and expects text at
  `candidates[0].content.parts[0].text`. The server must be supplied separately.
- Own-key generation uses `generateExtension({ provider, key, model, prompt })`.
  Gemini and Anthropic have separate adapters; OpenAI, Groq, and Mistral share
  the chat-completions format. Both generation paths use the same context prompt:
  latest full source once, latest request, and up to four recent successful requests
  within a 4,000-character history budget. Old source versions are not resent.
  Chat is local to the mounted builder and is not persisted. Reopening an edit
  starts with saved source and no history. Code extraction accepts `//start` /
  `//end`, plain code, or a surrounding Markdown fence; empty responses retain
  the draft. Provider requests support cancellation when leaving the builder.
- Only `api_key` is persisted by the API form. Provider/model refs are not
  persisted, and the active App does not restore the saved key on startup.
  Saving API settings switches the active session from guest to own-key mode.

## Implementation guidance

- Follow the surrounding function-component and hooks style. Match existing
  filenames and import casing exactly; the repo mixes camelCase and underscores.
- Reuse shared controls and existing inline SVG icons. Keep Tailwind utility
  styling consistent with the zinc palette, borders, and `dark:` variants.
  Dark styling is driven by a `.dark` ancestor, not automatically by OS theme.
- Keep provider request/response logic in `apiAdapter.jsx` and provider metadata
  in `providerConfig.js`. Model names in that file are configured values, not
  proof that a remote provider currently supports them.
- Keep API keys out of source, logs, screenshots, and fixtures. Preserve storage
  compatibility unless a requested change includes migration of existing data.
- For widget changes, consider storage scope, registration ID, immediate
  execution, and persistence together. Avoid reporting success if an async step
  failed, and account for invalid URLs or unavailable extension APIs.
- Keep fixes scoped to the requested behavior. Do not edit `dist/`,
  `node_modules/`, or the ZIP archive as source, or expand extension permissions
  incidentally. Keep this file current when architecture or commands change.

## Existing issues to account for

These are observed implementation gaps, not behavior to copy or a request to
fix them all during unrelated work:

- Apply is not transactional across Chrome APIs. A late error can leave the
  registration/page changed; the draft is retained and the error is displayed.

## Verification and handoff

For runtime changes, run lint and a build without the postbuild copy, then
manually exercise the affected extension flow. No `test` script is available.
Focused tests run with `node --test tests/widgetConversation.test.js tests/widgetStorage.test.js`.
The storage tests mock Chrome APIs; they do not verify real browser injection.
For documentation-only changes, verify paths, commands, and descriptions against
source; a build is unnecessary.

Historical lint baseline: **135 errors and 2 warnings**; after the global-widget
implementation, **110 errors and 0 warnings** remain in untouched files. ESLint
currently declares browser globals but not `chrome`; other failures include
unused bindings and many unresolved globals in the legacy file. Report existing failures
separately from new regressions; do not disable rules globally to hide them.

For widget lifecycle changes, check create/apply, reopen, toggle, reload, edit,
rename, and delete across unrelated websites. Seed old full-URL and base-scope
maps (including equal names and sites that are not open), then check automatic
migration, retry after failure, and disabled-state restoration after an update.
For generation changes, check guest/backend failure, own-key
configuration, provider errors, and outputs with/without code markers. Use mocks
or user-provided credentials for API checks rather than assuming live access.

In the handoff, state what changed, which checks ran, and any remaining runtime
limitations. A successful bundle alone does not verify Chrome API execution.
