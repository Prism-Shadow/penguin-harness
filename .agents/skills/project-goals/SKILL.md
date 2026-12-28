---
name: project-goals
description: Use before you plan, compare or accept a change to PenguinHarness and need to know what success means - for the whole project (quality, cost, speed), for one of its 19 components, or for the five scenarios that are its long-term goals. Says what each is measured by today, what must never happen, and what is not measured yet.
---

# Project goals

PenguinHarness lets people run, manage and improve many Agent apps in one place, with any model. A change is a success when it moves one goal below and worsens none.

## The whole project

Report quality, cost and speed together for a change to what an Agent reads or does: the old and the new version, on the same tasks and the same model. If one gets worse, say so and by how much, even when the others improve. How to run the comparison: [`empirical-research`](../empirical-research/SKILL.md).

| Goal | It means here | Measured by today |
| --- | --- | --- |
| Quality | The task is finished, correctly, with nothing broken on the way | A Benchmark's score in the Self-Evolution Workbench; the checks CI runs on a pull request (`.github/workflows/ci.yml`); a build walked as a new user (`tests/scenarios`) |
| Cost | Tokens and money for one finished task, failed attempts included | `penguin cost --by agent --json`; the token usage in the Trace; `prompt-cache-invariants` and `prompt-cache-lifecycle` in `packages/core/test` |
| Speed | Time and model requests until the task is finished; time until the first words appear | A model's first-token time and output rate by the speed test on Models; the round times in the Trace view. No automatic check yet: time per finished task is not measured on each change |

One lucky run is not a score. A number goes into a document only with the command, model and task that produced it.

## Components

One row for each. A path is a test unless it says otherwise; `(nightly)` marks a browser spec that does not run on each pull request. "Not measured yet" is a gap to close, not a pass.

| Component | Success looks like | Measured by | Never |
| --- | --- | --- | --- |
| `chat` | A request is written once, seen step by step, and can be steered or stopped at any time | `packages/web/e2e/smoke.spec.mjs`, `packages/web/e2e/interrupt-send.spec.mjs` (nightly) | A message, a reply or an approval is lost or runs twice |
| `a2ui` | A choice, form or chart is quicker to use than the text it replaces | `packages/a2ui/test/a2ui-check.test.ts`, `packages/a2ui/test/a2ui-fallback.test.ts`; how often people use it: not measured yet | An answer is sent before the person presses Send |
| `machines` | Work on another computer feels like work on this one, also after a lost connection | `packages/server/test/machines-history-cache.test.ts`, `packages/web/e2e/session-offline.spec.mjs` (nightly) | An update or a reconnect interrupts running work |
| `project` | One setup serves everybody in it, and Projects stay apart | `packages/server/test/authz.test.ts`, `packages/web/e2e/project-switch.spec.mjs` | Something of one Project shows in another |
| `agent` | It does its kind of work better with each version, and any version can be restored | Benchmark scores for each version, `packages/server/test/agent-transfer.test.ts` | An Agent changes its own limits, or an update overwrites a person's edits |
| `workspace` | The Agent works in the chosen folder and the results are found there | `packages/core/test/workspace.test.ts`, `library/sandbox/test/sandbox-floor.test.ts` | With the sandbox on, a write lands outside what its policy allows |
| `session` | Any conversation can be found, reopened, copied and continued | `packages/core/test/resume.test.ts`, `packages/server/test/session-fork.test.ts` | History is lost, or reads differently after a reload |
| `model` | Any listed model works after one key, with its price and abilities shown correctly | `library/model/test/model-catalog.test.ts`, `packages/core/test/model-connection.test.ts` | A key goes to a server it was not entered for |
| `plugins` | One step to install, one to remove; the Agent can use it in the next context | `packages/server/test/plugin-library.test.ts`, `packages/server/test/plugin-uninstall.test.ts` | A failed install leaves half a plugin, or removing one deletes people's data unasked |
| `app-center` | Every app is found in one place, opens where it was left, and works on in the background | `packages/server/test/app-center.test.ts`, `packages/web/e2e/app-center.spec.mjs` (nightly) | Closing or updating an app loses what was typed in it |
| `cost` | People see what a day, an Agent or a model cost, and believe the number | `library/observability/test/usage.test.ts`, `packages/core/test/usage-cost.test.ts`; difference from the provider's bill: not measured yet | A missing price is shown as free |
| `resources` | It is clear what runs, what fills the disk, and what is safe to stop or remove | `plugins/task-manager/test/tree.test.ts`, `plugins/storage/test/cleanup.test.ts` | A clean-up removes something still in use |
| `file-browser` | The result is seen and corrected beside the chat, without another program | `packages/server/test/workspace-files.test.ts`, `packages/web/e2e/files-folders.spec.mjs` (nightly) | A save overwrites a newer version from the Agent |
| `terminal` | A real shell in the working folder that is still there after a reload | `packages/web/e2e/terminal.spec.mjs`, `packages/server/test/terminal-stream.test.ts` | The page takes a key that the shell needs, or a second person reaches the shell |
| `trigger` | A task starts on time, once, and its result is where the person looks | `library/platform/test/scheduler.test.ts`, `packages/server/test/schedules.test.ts` | One time slot fires twice, or a task that can never run is accepted |
| `browser` | The Agent finishes web work in the person's accounts, and the person can take over at once | `plugins/browser-automation/test/server/takeover.test.ts`, `packages/web/e2e/browser-chrome-mode.spec.mjs` (nightly); success on real websites: not measured yet | It types a person's password, or acts while the person holds the page |
| `world` | Work is given and received in a chat app, files included | `packages/server/test/messaging.test.ts`, `packages/server/test/messaging-restart.test.ts` | Part of a message is dropped without saying so |
| `search` | An answer rests on pages that were read, and names them | `packages/server/test/multimodal-tools.test.ts` for the requests; quality of the answers: not measured yet | A source is named that was not read |
| `multimodal` | A model that cannot see, draw or speak hands the job to one that can | `packages/server/test/multimodal-tools.test.ts`, `plugins/multimodal-tools/test/jobs.test.ts`; quality of the results: not measured yet | A paid request starts that nobody asked for or can see |

## Scenarios

The product's long-term goals: a person can walk each one from start to end. The end-to-end tests run every night and walk the main steps, not all of them; the scenarios on the Harness Map mark which. They use a scripted model, so they show that the road is open and not how well a real model walks it. A spec named here that is not in the tree yet is still being written: until it is, that scenario has no automatic check.

### Many Agent apps, one place

Fully working: several apps and conversations run at the same time, one window shows what each is doing and what it costs, and none waits for or disturbs another.
Walked by: `packages/web/e2e/journey-many-apps.spec.mjs`.
Missing: a spending limit for ordinary conversations, an order of priority between apps, and the cost of each app (the Cost Center counts by Agent and by model).

### An Agent that improves itself

Fully working: a person says what the Agent should do better, it is tested on such tasks, and only a version that scores higher is kept.
Walked by: `packages/web/e2e/journey-rsi.spec.mjs`.
Missing: a way to know whether the test itself is a good one; a person who knows the work still has to judge it.

### An app from one sentence

Fully working: one sentence makes an app that works at once, changes while it is open without losing data, and can be shared.
Walked by: `packages/web/e2e/journey-one-sentence-app.spec.mjs`.
Missing: sharing in one step. Publishing opens pull requests that people review.

### Multimodal robots

Fully working: a bot in a chat app understands text, pictures, voice and video, does the work, and sends back text, files, pictures or speech.
Walked by: `packages/web/e2e/journey-chat-robot.spec.mjs`.
Missing: voice messages on Feishu and Telegram, understanding a video, live calls, and approving a tool call from the chat app.

### Hands-off web operations

Fully working: repeated work in the person's own web accounts is done on time without them, and the result arrives in their chat app.
Walked by: `packages/web/e2e/journey-web-operations.spec.mjs`.
Missing: getting past an expired sign-in or a captcha, and making up a run missed while the server was off.
