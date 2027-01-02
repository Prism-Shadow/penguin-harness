# Session

The stored conversation: its Trace, its row and list, resume, compaction, archive, fork, deletion, title. Sending, streaming and approving are `chat.md`; the Workspace it runs in is `workspace.md`.

## Where it lives

| Path | Holds |
| --- | --- |
| `<agent>/traces/<date>/<sessionId>_<index>.jsonl` | the record of truth, one file per model context |
| `<agent>/scratchpad/<sessionId>/` | the Session's own files: attachments, cut tool output, plan and goal files |
| `packages/core/src/trace/` | writer, reader, resume, file names |
| `packages/core/src/engine/compaction-rules.ts`, `compaction-carry.ts` | when to compact, what the next context opens with |
| `library/trace/src/` | index, reads for the web, pages, line index, export and import |
| `library/session/src/` | `listing.ts`, `session-service.ts`, `session-deletion.ts`, `runtime/title-generator.ts`, `repos/sessions.ts` |
| `library/session/src/web/session-list/`, `packages/web/src/state/sessions.tsx` | the sidebar list |
| `packages/web/src/lib/history/` | history reads of an open chat |
| `packages/cli/src/commands/{session,ls,log,subagents}.ts` | `penguin session` except `input` |

## Rules

Trace
- Append only. Never rewrite a line, never reorder. A new context starts a new file with its own `session_meta`.
- Write no `partial_*` record and no nested child message; the parent gets one `subagent` pointer.
- Keep the provider's `fidelity` payload byte for byte: a rewritten one breaks replay at the provider.
- The Trace is truth, the database an index. After a miss in a cache, look on disk before saying a file is absent.
- Tolerate a cut last line and skip a damaged middle line with a diagnostic. Never drop a parseable record.
- Attribute a record on replay by its position, not by its timestamp.

Resume and compaction
- The live engine and the replay share one computation of what a new context carries (`compaction-carry.ts`). Change it there, never on one side.
- An open context keeps the prompt its file recorded. A new context is built whole from the current Agent State. Never change prompt or tools inside a context: the provider's prompt cache is lost.
- Replay only finished turns, with every tool call paired with its output.
- A context closed by a compaction stays closed after a restart; resume opens the next one with the summary.
- A model switch is a compaction plus a `session_update`. It opens no file by itself.

Row and lists
- Compute the list a Session is in on every read (`listing.ts`) and send the answer as `archived`; no client works it out again. Nothing on disk is rewritten to move a Session.
- Sessions that a program opened (Agent API, schedule, `penguin run`, workbench) are archived until a person unarchives them. Company and subagent Sessions are in no list.
- Lists read the database only. Do not open Traces for a page of rows.
- Page by activity with a cursor and compare ids with `<` and `>`. `localeCompare` orders differently from SQLite and skips rows.
- `PATCH` checks everything before it writes anything, and re-reads the row after.
- The source is in `session_meta`, not in a column. Add a source to `listing.ts` and to the row marks together.
- A manual title wins over a generated one, also when the generator ends later.

Fork and deletion
- Fork at a turn boundary of an idle Session. Copy Trace and scratchpad, share the Workspace, remove the new row if the copy fails.
- Delete files first, then rows, so a stopped deletion is still listed and can be run again. Children go with the parent, except those a fork only inherited.
- A file the system refuses to delete is reported and does not stop the deletion.

## Change together

- A record or its order: writer, resume, `library/trace` reads, `library/session/src/transcript/stream-model.ts`, `packages/amsp`, `sessions-and-traces.*.md`. Old Traces must still open: ask the owner before dropping a form.
- What a compaction carries: the engine, resume, the summary rows in the web, the prompt-cache suites.
- A list rule: server `session-service.ts`, web `lib/session-grouping.ts`, CLI `session ls`, the archive page.
- A field of the Session row: a schema migration (PRFC-0007), the DTO in `library/session`, the CLI's `--json`.
- History pages: `library/trace` and the remote-machine leg (`history-lines.ts`), which serves the same page over a connection.

## Prove it

- Trace and resume: core `trace.test.ts`, `resume.test.ts`, `compaction.test.ts`, `compaction-carry.test.ts`, `prompt-cache-*.test.ts`.
- Lists: server `session-index.test.ts`, `sessions-archive.test.ts`, `archived-sessions.test.ts`, `session-source.test.ts`; web `session-grouping.test.ts`.
- Pages: `library/trace/test/`, server `history-*.test.ts`.
- Fork, delete, switch: server `session-fork.test.ts`, `session-delete-*.test.ts`, `session-switch-model.test.ts`.
- CLI: `packages/cli/test/session-commands.test.ts`.

## Read more

- `packages/docs/content/sessions-and-traces.en.md`, `amsp-records.en.md`, `agent-loop.en.md` (compaction)
- `packages/docs/decisions/issue-293-session-fork.md`, `rfcs/PRFC-0007-schema-migrations.md`, `rfcs/PRFC-0018-amsp.md`
