# Web E2E (Playwright)

Browser end-to-end tests: chat (thinking + tool approval + tool execution + second-turn
reply), the iconified stats line (cost conversion / copy reply), Session fork (footer action
right of copy, confirm-gated, and no stray request after deleting the fork), Traces (per-Task
timeline + legend + hover-linked highlighting), Workspace file preview (sandboxed HTML
rendering, path hidden by default). The LLM is driven by `mock-llm.mjs` (a mock Anthropic
Messages SSE endpoint) — no network access.

```sh
pnpm --filter @prismshadow/penguin-web test:e2e          # build + start the server + run the tests
SKIP_BUILD=1 pnpm --filter @prismshadow/penguin-web test:e2e   # skip the build
```

A spec that needs a theme, a light or dark mode, a language or a background sets it on the
account with `account-prefs.mjs`, after logging in and before the page loads. These preferences
belong to the account, and at sign-in its copy replaces whatever the browser's `localStorage`
holds, so a seeded `penguin.themeId` or `penguin.lang` gives way to what an earlier test of the
same user left there. Keys that stay in the browser, such as `penguin.sidebarGroupMode`, are
still seeded with `addInitScript`.

A question for approval is answered with `answer(button)` from `approvals.mjs`: a press that comes
as the question appears decides nothing, for a person either.

PR CI runs `smoke.spec.mjs`, three browser scenarios against the real HTTP server and core:
sign-in and its cookie across reload; a pending approval that must not write until allowed;
and completed history plus a working follow-up after reload. The last scenario covers the
post-reload send regression from #89. Only the LLM boundary is replaced by the shared mock.
Beside it CI runs `sticky-rows.spec.mjs`: a work group's head and an open tool row stay pinned
at the top of the transcript while the output scrolls under them, with and without a custom
background.

PR CI also runs `project-switch.spec.mjs`: two Projects with distinct Agents, switched while
their lists are still loading — one late Agent list forced with a route delay, and a slow-machine
run with the renderer CPU throttled and every API answer delayed from a fixed seed. It fails on
anything of one Project shown under the other, on any request that pairs a Project with an Agent
it does not have, and on any `agent_not_found` answer.

PR CI also runs `page-switch.spec.mjs`: a change of page read on every painted frame, never empty,
never two pages through each other, and the message box in its place from its first frame, while
the messages are read and when they cannot be.

PR CI also runs `model-picker.spec.mjs`: the `/model` dialog and the message box's picker have the
same four edges on every painted frame while a search is typed and emptied and another provider is
chosen; a low window opens on the current model, and a small phone's sheet fits the window.

PR CI also runs `dock.spec.mjs` and `terminal.spec.mjs`, the only browser tests that run a real
shell through the server: each conversation keeps its own dock tabs (nothing of one shows in
another), a new shell starts in the conversation's Workspace, a failed shell create surfaces as
a toast and a later attempt recovers, and a shell keeps its screen across a reload.

```sh
pnpm --filter @prismshadow/penguin-web test:e2e smoke.spec.mjs project-switch.spec.mjs page-switch.spec.mjs model-picker.spec.mjs sticky-rows.spec.mjs dock.spec.mjs terminal.spec.mjs
SKIP_BUILD=1 pnpm --filter @prismshadow/penguin-web test:e2e smoke.spec.mjs project-switch.spec.mjs page-switch.spec.mjs model-picker.spec.mjs sticky-rows.spec.mjs dock.spec.mjs terminal.spec.mjs
```

The jobs "What the owner sees" 1 to 3 of Kit Checks share the specs that `owner-sees.mjs` lists,
dealt out by the minutes each entry names: faults a person notices at once, such as something that
jumps when another conversation is opened, a menu whose keys do nothing, or a picture that is not
there. Each entry says in plain words what a red spec means; `owner-sees-reporter.mjs` puts those
words into the run's summary. An entry's `known` names faults somebody is repairing: the test, how
its error begins, and the branch. The test runs and is named, and that error does not turn the job
red. Any other error of the same test does. A push to a topic branch gets the rules and the limits
alone. Every other job, these two among them, runs only for a commit with `Final: yes` or
`Check: yes` on a line of its message, or when Kit Checks is started by hand on the branch
(`scripts/ci-how-much.mjs`). To run the same set here
(`1/3` behind `owner-sees.mjs` prints the first job's third):

```sh
pnpm --filter @prismshadow/penguin-web test:e2e $(node packages/web/e2e/owner-sees.mjs) --reporter=list,./e2e/owner-sees-reporter.mjs
```

`copy-style.spec.mjs` is run on demand, not in CI: copying selected text in the dark theme —
⌘C on the conversation, its menu's Copy row, the Files panel's Markdown preview — writes the
selection's text as `text/plain` alone, and a selection in the composer still copies the
composer's own.

Arguments are forwarded to Playwright, so a spec path or `--grep` selects a focused run.
With no arguments the runner executes every browser spec. `SKIP_BUILD=1` requires a current
server/web build and their workspace dependencies; the default runner builds them in dependency
order. It uses a temporary data root and stops its server and mock on exit.

The first run requires `pnpm --filter @prismshadow/penguin-web exec playwright install chromium webkit`
(add `--with-deps` on Linux CI). No provider credentials or external LLM service are needed.
Failed tests retain a trace and screenshot under `packages/web/test-results/`. Server and mock
logs are written to `packages/web/e2e-logs/` (override with `E2E_LOG_DIR`) and their tails are
printed if startup or tests fail.

The runner (`run.sh`) is POSIX-only and deliberately stays that way: `pnpm test` never
invokes it (only the separate `test:e2e` script does), so a Windows checkout builds and
tests fine without it. To run the browser e2e on Windows, use Git-Bash
(`bash e2e/run.sh` from `packages/web`).

## Calls to the server

Most API calls of a page ride its API socket, not plain HTTP. `page.on("request")` and
`page.route` see only what stays on HTTP (`/api/me`, `/api/terminals/**`, uploads, downloads,
file contents, frames of apps). A check that a call was **not** made can't fail with them.
Use `api-socket.mjs`:

- `watchApi(page)` records every call, whichever way it travels: `api`, `sent(method, path)`.
- `watchSocket(page)` holds back, answers or silences calls on the socket.

## What a spec looks for

Find controls by role and name first, then by `data-slot` or a test id. A hook that the source no
longer has makes a check for its absence pass for ever.
