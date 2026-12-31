# Trigger (scheduled tasks)

Sends a prompt to an Agent at a set time, once or on a fixed interval, into an existing Session or a new one. It only decides when and where; running the turn is the Session runtime's job, and events other than the clock are not triggers here.

## Where it lives

| Path | Holds |
| --- | --- |
| `library/platform/src/scheduler.ts` | `Scheduler`: the tick, reconcile, fire, queue, archive |
| `library/session/src/schedule-file.ts` | Parsing, validation and slot arithmetic, pure |
| `library/session/src/schedule-store.ts` | Reading, writing and archiving files; the mtime-gated cache |
| `library/session/src/schedules.ts` | HTTP routes per Agent and per Project |
| `packages/server/src/http/routes/schedules.ts` | Binds those routes to the server |
| `library/session/src/repos/schedules.ts` | Run state, table `schedule_state` |
| `library/session/src/cli/schedule.ts` | `penguin schedule` |
| `library/session/src/web/schedules/` | The dock panel and both dialogs |
| `library/agent/src/web/agents/schedules-tab.tsx` | The Agent settings tab |
| `<agent>/agent_state/schedule/<name>.toml` | One task per file; finished ones in `schedule/expired/` |

## Rules

- Treat the file as the user's intent: never rewrite its content. The system may only move it, unchanged, into `expired/`.
- Keep run state (last slot, fired, missed, invalid, creator) in SQLite, never in the file.
- Send every writer through `parseScheduleFile`, so a hand edit and an API save obey the same rules. An invalid file is skipped, recorded and listed under `invalidFiles`; it never stops the others.
- Never backfill. A slot due before the scheduler first saw the task is consumed without firing; a one-shot in that position is marked missed.
- Mark the slot before dispatching, and never retry it: a failed send must not become a second run.
- Queue at most one fire per task while its Session is busy. The queue is in memory, so a restart drops it.
- When the bound Session is gone, mark the task invalid until its file changes; do not open another Session in its place.
- Archive a finished task before publishing `schedule_fired`: the refetch that event causes must not list it. Leave a task with a queued fire until that fire is sent.
- Keep `provider` and `model_id` a pair, and `session_id` exclusive with `workspace` and the model.
- Refuse at save what could only surprise later: a one-shot start or an end in the past, a pair no configured model has, no model when the Project has no default.
- Take the creator only from a person's own sign-in. The local API token and a hand edit name nobody, because the creator decides whose Chrome a run drives.
- Open unattended Sessions with `allow-all`: nobody is there to answer an approval.
- Changing `start_at` makes a new instance of the task; changing anything else keeps its run state.
- An unchanged tree must tick on `stat` alone, with no `readdir` and no read. Route writes bypass the gate by forcing a reconcile.
- Reads are for Project members, writes for owners.
- The timer belongs to one App generation: start it in `start()`, stop it through `effect`.
- A machine's tasks live on that machine and fire there. The panel reaches them through the machine proxy; this server's scheduler never fires them.
- Build and parse the `[scheduled_task]` block only with core's marker module (`packages/core/src/internal/session-support.ts`); the Web App folds it with the same parser.

## Change together

- A field of the file: `schedule-file.ts`, `serializeSchedule`, the DTO in `contract.ts`, the CLI flags, `schedule-form-modal.tsx`, both dictionaries, `configuration#schedules` and `cli#penguin-schedule`.
- What an Agent is told: the roster placeholder in `packages/core/src/state/agent-state.ts`, the instruction tails in `packages/web/src/lib/strings*.ts` (`aiCreateTail`, `aiCreateInSessionTail`) and `penguin-orchestration/reference/trigger.md`.
- A status: `schedules-status.ts`, the CLI's status column, the panel's row, the alarm clock mark in the sidebar.

## Prove it

- Fire, queue, archive, no backfill: `library/platform/test/scheduler.test.ts`
- Routes, refusals, creator: `packages/server/test/schedules.test.ts`
- Panel, form, wording: `library/session/src/web/test/schedule-*.test.ts`

Tests drive `tickOnce()` with a fake clock; never wait for the real tick.

## Read more

- `packages/docs/content/schedules.en.md`, `configuration.en.md` (Schedules), `agents.en.md` (Schedules tab)
