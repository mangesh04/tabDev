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
| `src/App.jsx` | Active-tab URL lookup, popup navigation, shared API refs, and edit state |
| `src/components/mainContainer.jsx` | Shared popup layout and surface styles |
| `src/components/widget_manager.jsx` | Manager screen and builder entry point |
| `src/components/widget_list.jsx` | Storage loading, registration status, toggle/delete/edit operations |
| `src/components/widget.jsx` | Individual widget row and action controls |
| `src/components/build_widget.jsx` | Experimental widget chat, code editor, generation, save/apply, and editing |
| `src/components/widgetConversation.js` | Bounded generation context and code-response extraction |
| `src/components/settings.jsx` | URL scope selection and API configuration entry point |
| `src/components/use_api.jsx` | Provider/model/key form and API-key persistence |
| `src/components/providerConfig.js` | Provider identifiers, model lists, endpoints, and auth metadata |
| `src/components/apiAdapter.jsx` | Provider-specific requests and response extraction |
| `src/components/button.jsx`, `backBtn.jsx`, `settingsBtn.jsx`, `icons.jsx` | Shared controls and SVG icons |
| `src/index.css` | Tailwind import, class-based dark variant, and font theme |
| `src/App.css` | Currently empty; imported by App |

`landing.jsx` and `host.jsx` contain earlier onboarding/host-selection screens;
their rendering is commented out in `App.jsx`. `editor.html` is an exposed
placeholder with no script entry. `src/lib/widgit_manager.js` is an unimported
legacy DOM implementation with unresolved globals; do not treat it as the active
widget manager. `src/components.zip` is an archive, not editable source.
`README.md` still contains the Vite template and is not product documentation.

## Runtime flow and data contracts

- App starts at `WidgetManager`; `changePopup("BuildWidget")` opens the builder.
  Settings and its API form use component-local visibility state.
- App keeps `apiKey`, `apiConfig`, and `isGuest` in refs. `apiConfig.current` is
  expected to contain `{ provider, model }`; guest mode initially equals `true`.
- Widget storage is `chrome.storage.local[storageKey] = { [widgetName]: script }`.
  A storage key is either the full active URL or a base scope constructed as
  `${protocol}//${hostname}/*`. This construction currently omits the port.
- WidgetList reads both URL scopes. It merges names for registration lookup but
  renders rows from both maps, attaching `storageKey` to each row. Do not assume
  equal names from different scopes are safely distinguished.
- Registration IDs currently equal widget names and are shared across scopes.
  Enabled state comes from `chrome.userScripts.getScripts`, not a stored flag.
- Edit navigation transfers `{ name, script, storageKey }` through
  `sessionStorage["edit_widget"]`. The builder reads it in a state initializer
  and removes it in its mount effect, retaining its scope under StrictMode.
- Apply executes code immediately in the active tab, registers it for subsequent
  matching page loads, and persists its source. Editing unregisters/removes the
  old registration first and removes old storage only after browser operations succeed.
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

- `WidgetManager` renders an extra `<WidgetList />` without props; it stays empty.
- WidgetList's empty-state condition is `widgets.length === -1`, so it never shows.
- List toggle/delete use `appHost` instead of each row's `storageKey`, which
  mishandles base-scope entries. Duplicate names also collide in registration
  IDs, React keys, and name-based row updates.
- Apply is not transactional across Chrome APIs. A late error can leave the
  registration/page changed; the draft is retained and the error is displayed.

## Verification and handoff

For runtime changes, run lint and a build without the postbuild copy, then
manually exercise the affected extension flow. No `test` script is available.
Focused context/parsing tests run with `node --test tests/widgetConversation.test.js`.
For documentation-only changes, verify paths, commands, and descriptions against
source; a build is unnecessary.

Lint baseline observed during this review: **135 errors and 2 warnings**.
ESLint currently declares browser globals but not `chrome`; other errors include
unused bindings and many unresolved globals in the legacy file. The two warnings
are hook dependencies in BuildWidget and WidgetManager. Report existing failures
separately from new regressions; do not disable rules globally to hide them.

For widget lifecycle changes, check create/apply, reopen, toggle, reload, edit,
rename, and delete using both full-URL and base scopes, including equal names
across scopes. For generation changes, check guest/backend failure, own-key
configuration, provider errors, and outputs with/without code markers. Use mocks
or user-provided credentials for API checks rather than assuming live access.

In the handoff, state what changed, which checks ran, and any remaining runtime
limitations. A successful bundle alone does not verify Chrome API execution.
