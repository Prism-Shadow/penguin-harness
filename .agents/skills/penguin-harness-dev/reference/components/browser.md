# Browser

The browser that a person and an Agent share, driven by `penguin browser`: the desktop app's built-in one, or the person's own Chrome through an extension. It is a preinstalled plugin. Reading public pages and web search are not its job (`multimodal-tools`), and neither is driving other desktop programs.

## Where it lives

| Path | Holds |
| --- | --- |
| `plugins/browser-automation/src/server/module.ts`, `service.ts`, `routes.ts` | The module; who gets which browser; `/api/builtin-browser` |
| `plugins/browser-automation/src/server/link.ts` | The seam to a far side, with its declared capabilities |
| `plugins/browser-automation/src/server/shell-link.ts`, `extension-link.ts`, `hub-link.ts` | The desktop shell, the extension, and on a machine the server that added it |
| `plugins/browser-automation/src/server/backend-runtime.ts`, `driver.ts`, `tabs.ts` | Tabs and events of one browser, on any link |
| `plugins/browser-automation/src/server/actions.ts`, `page-scripts/`, `target.ts` | scan, exec, click, type; finding an element |
| `plugins/browser-automation/src/server/lease.ts`, `input-gate.ts` | Whose turn it is, and whose input passes |
| `plugins/browser-automation/src/server/cdp-policy.ts`, `extension-pairing.ts`, `import/` | Refused raw commands, pairing, import from a system browser |
| `plugins/browser-automation/src/cli/`, `src/web/` | The command; the panel, overlay and settings |
| `packages/browser-extension/` | The Chrome extension, with its own `src/policy.ts` |
| `packages/desktop/src/builtin-browser.ts`, `builtin-browser-rules.ts` | Hosts the pages under Electron; the rules, testable |
| `packages/server/src/hmr/legacy-browser.ts` | Frozen copy for older runtimes |

Data: `<root>/builtin-browser/` (history, settings, icons), table `browser_extensions` in `web.db`.

## Rules

- Never fall back from one browser to the other. An unavailable one answers `browser_unavailable` with its reason: the other holds different accounts.
- Branch on the link's `capabilities`, never on the backend's name.
- An Agent acts for the person driving its Session, in that person's Chrome only. The built-in browser, its import, history and data are for admins.
- Choosing a browser, pairing, taking or handing back control and "Let me use the browser while the Agent drives" are a person's acts: 403 `human_required` for the API token.
- Send all Agent input through the gate. After a takeover it answers `user_in_control`, but releases of a button or key still pass, or the page keeps them pressed.
- `Input.setIgnoreInputEvents` belongs to the gate; refuse it as a raw command.
- Keep the refusals for Chrome (cookies, storage, files, other targets) on both sides, server and extension. Neither trusts the other.
- Run our page scripts in an isolated world and never enable the `Runtime` or `Console` domain: a page can detect it.
- Never send a click twice. When the outcome is unknown, say so.
- Press only an element that is visible, still and uncovered, and answer with the reason otherwise.
- Built-in tabs belong to a Session, sign-ins to a Project. In Chrome all Sessions share one tab group, and tabs outside it are never touched.
- Never re-parent a `<webview>`: it reloads. It stays in one layer and is laid over the panel by coordinates.
- Carry the extension's token only in the WebSocket subprotocol and store its hash. Read no cookies there and check the Origin. A pairing code works once.
- Validate every frame from a far side; a bad one is dropped and never takes the server down.
- Dispose links, leases and timers with the App generation, so that a hot update leaves no second driver.
- The Agent never types a password; the Skill sends the person to the panel.

## Change together

- A command or flag: `src/cli/`, its messages in both languages, the route, `skills/browser-automation/SKILL.md` with its version, `cli#penguin-browser`.
- An error code or reason: the server, the CLI's explanation, the Skill's list.
- A frame on a link: the types in the server's api, desktop shell, extension (`src/wire.ts`) and hub. A published extension and an installed desktop app are older than the server.
- A refused method: `cdp-policy.ts` and the extension's `policy.ts`.

## Prove it

- Actions, tabs, control: `plugins/browser-automation/test/server/` (`routes`, `runtime-chrome`, `target`, `takeover`, `input-gate`)
- Machines: `hub-link.test.ts`, `machine-relay.test.ts` in the same folder
- Panel: `plugins/browser-automation/test/web/`
- Pairing and who gets what: `packages/server/test/builtin-browser/`, `legacy-browser.test.ts`
- Extension: `packages/browser-extension/test/`, then `packages/browser-extension/e2e/run.sh` in a real Chrome
- Shell: `packages/desktop/test/builtin-browser-rules.test.ts`, then `packages/desktop/scripts/builtin-browser-smoke.mjs`

The fakes answer at once and in order. A change to input or focus also needs a real page.

## Read more

- `packages/docs/content/builtin-browser.en.md`, `cli.en.md` (penguin browser), `server-api.en.md` (Agent Browser)
