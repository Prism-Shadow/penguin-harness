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

What a spec has to expect of the app:

- A page that was opened stays mounted, hidden, when another takes its place, so the page can hold
  two composers or two "Send" buttons. Scope to the page on screen
  (`[data-workspace-page="chat:<session id>"]`) or filter by `visible: true`.
- The page's own API calls travel over one WebSocket (`/api/socket`), where `page.route` and
  `page.on("request")` do not see them. `api-socket.mjs` watches, delays and answers them.
- Frost, the default theme, draws no status marks. A spec that reads one sets `themeId: "github"`.
- A copy reaches the clipboard a moment after the click: poll `readText`.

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

PR CI also runs `dock.spec.mjs` and `terminal.spec.mjs`, the only browser tests that run a real
shell through the server: each conversation keeps its own dock tabs (nothing of one shows in
another), a new shell starts in the conversation's Workspace, a failed shell create surfaces as
a toast and a later attempt recovers, and a shell keeps its screen across a reload.

```sh
pnpm --filter @prismshadow/penguin-web test:e2e smoke.spec.mjs project-switch.spec.mjs sticky-rows.spec.mjs dock.spec.mjs terminal.spec.mjs
SKIP_BUILD=1 pnpm --filter @prismshadow/penguin-web test:e2e smoke.spec.mjs project-switch.spec.mjs sticky-rows.spec.mjs dock.spec.mjs terminal.spec.mjs
```

The `journey-*.spec.mjs` specs follow a person from the first click to the result, and run in Nightly
with the whole suite. The model is scripted, the Agent's work is not: the mock answers with a command
that runs `journey-agent.mjs` in the conversation's shell, which writes the files and calls the
server as a real Agent does.

Five of them take a walk from `walks/`, each in English and Chinese. A walk is one function per step,
which does on screen what the step tells a person to do, by the words on the buttons, and throws
unless what the person should see is there; it knows no model and no account, so the same file also
runs against a real one. `WALK_SHOTS=<directory>` photographs every step.

- `journey-one-sentence-app.spec.mjs` takes `walks/plugin-app.mjs`: a sentence makes a finance app, and
  a second one changes it.
- `journey-rsi.spec.mjs` takes `walks/self-improving-agent.mjs`: an Agent is scored on a Benchmark the
  person wrote, and its next version scores higher.
- `journey-support-agent.spec.mjs` takes `walks/support-agent.mjs`: from
  `packages/landing/public/practice/shop-guide.md` and one sentence, an Agent, its questions and its
  rising scores.
- `journey-chat-robot.spec.mjs` takes `walks/robots.mjs`. It connects a Feishu bot to `journey-feishu.mjs`,
  which speaks the platform's wire format, and draws with `penguin tools`.
- `journey-web-operations.spec.mjs` takes `walks/browser-operations.mjs`. It pairs the Chrome extension of
  `packages/browser-extension` with the server and drives that Chromium with `penguin browser` on the
  practice shop (`packages/landing/public/practice/shop`), served by `journey-shop.mjs`.

The last two end with the scheduled task that repeats them, so a language takes two to three minutes.
The runner builds the extension and the CLI for them even with `SKIP_BUILD=1`.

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
