# Chat

One running conversation: sending, steering, queueing, interrupting, approving, subagents, and the live stream that shows it. It does not own the stored conversation: listing, Trace, compaction, fork and deletion are `session.md`; the turn loop belongs to the engine.

## Where it lives

| Path | Holds |
| --- | --- |
| `packages/server/src/http/routes/sessions.ts` | the routes: tasks, steer, follow-ups, approvals, abort, SSE, fork |
| `library/platform/src/session-manager.ts` | live Sessions on the server; one Task, compaction or model switch at a time |
| `library/session/src/runtime/` | event channel, live tail, input echo, stream images, approvals |
| `packages/core/src/engine/context-engine.ts`, `steering.ts` | the loop, the only holder of loop state; how steering becomes input |
| `packages/core/src/environment/tools/{run,input}-subagent.ts`, `subagent/` | subagents |
| `packages/web/src/lib/amsp/` | stream controller (protocol); no React |
| `library/session/src/transcript/` | stream model (records to view), shared by the Web App and `penguin chat --tui` |
| `library/session/src/web/chat/` | the page, the message stream, the composer |
| `library/session/src/cli/`, `packages/cli/src/commands/{run,input,chat}.ts`, `packages/cli/src/tui/` | the CLI, and its full screen |
| `plugins/goal`, `plugins/plan` | goal and plan modes, as hook packages |

## Rules

Sending
- Refuse a second Task while one runs. A send to a busy Session says what it wants (`steerIfBusy`, `queueIfBusy`, `interrupt`); the server decides against the live state, never the client from its last snapshot.
- Subscribe to the stream before posting the Task, or the first events are lost.
- Delete a Task's attachments when the Task is refused; consume staged uploads only after it is accepted.
- Interrupt is stop, then send. Undelivered steering returns to the composer.
- Put images inside the `[user_steering]` block before it is wrapped: a text after the closing tag makes every renderer read it as a new Task.
- A mode change in the composer goes through `composer-send.ts`. What cannot be sent leaves Stop on the button, never a disabled Send.

Stream
- Event ids are `<epoch>-<seq>`. A new channel means a new epoch, so an old id always misses and gets `resync_required`; never replay across epochs.
- Feed the live tail in the same tick as the publish. A gap there is a doubled or lost fragment after a reload.
- Echo user input exactly once, behind `task_begin`.
- Trust `task_state` from the stream over any list row.
- Never write `partial_*` records or a child's nested messages to the parent Trace.
- AMSP records are closed: derive a fact from existing records before asking for a new field.
- Send images as links on the web stream only; the engine and the Trace keep their own form. Serve raster types only, never SVG or HTML.
- "One turn" is computed in four places: `library/trace` `message-window.ts`, `trace-service.ts`, `stream-model.ts`, web `outline-model.ts`. Change them as one.

Approvals
- Re-read the mode from the database for every decision, so a change applies to a running Task.
- The command policy outranks the mode and a hook's `allow`: `deny` always refuses, `ask` goes to a person in every mode but `deny-all`.
- Deny at once when nobody can answer (company Sessions). Never leave a Task waiting.
- Ending the parent's Task leaves a child's pending approval open: it belongs to the child.
- An API token never counts as the person driving a Session (`session-drivers.ts`).

Subagents
- Depth is one. The child takes the parent's Workspace, model and thinking level, never the Project defaults.
- Sending a message to a child never blocks; only an empty poll waits.
- There is no kill. An idle child may be released and is revived when messaged.
- Report the end of a round the model started. Stay silent for rounds a person started and rounds aborted on purpose.
- A deliberate stop reports `stopped`, not `failed`: a model restarts what it believes crashed.

## Change together

- A route or server event: `contract.ts` in `library/session`, the web client, the CLI (`server-session.ts`), `packages/docs/content/server-api.*.md`.
- A tool's description or schema: the prompt-cache suites of core, `packages/docs/content/tools.*.md`.
- A web string: both `packages/web/src/lib/strings.ts` (zh) and `strings-en.ts`. A CLI string: the `*.messages.ts` beside the command.
- A new web endpoint: its mock in `packages/ui-gallery/src/app/mock`.
- A CLI flag of `run` or `input`: `packages/docs/content/cli.*.md` and `penguin-orchestration/reference/chat.md`.

## Prove it

- Steering, queue, interrupt: server `steer.test.ts`, `steer-if-busy.test.ts`, `interrupt.test.ts`; web half `composer-send.test.ts` (library/session).
- Channel and reload: `library/session/test/{channel,live-tail,stream-images,stream-model}.test.ts`, web `stream-controller.test.ts`.
- Approvals: `library/session/test/approval.test.ts`, server `session-policy-ask.test.ts`.
- Subagents: core `subagent.test.ts`, `subagent-resume-disposal.test.ts`.
- CLI: `packages/cli/test/{input,run-quiescence}.test.ts` with `FORCE_COLOR=0`.
- What a person sees while a reply streams: Playwright, `packages/web/e2e/run.sh reload-midstream`.

## Read more

- `packages/docs/content/chat.en.md`, `goal-mode.en.md`, `tools.en.md` (approval, subagents), `agent-loop.en.md`, `server-api.en.md`
- `rfcs/PRFC-0018-amsp.md`, `.agents/skills/penguin-harness-frontend/SKILL.md`
