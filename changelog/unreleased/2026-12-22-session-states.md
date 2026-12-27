# Archived conversations never run

- **Date:** 2026-12-27
- **Type:** feat
- **Scope:** `server`, `web`, `cli`, `library/session`, `library/platform`, `library/messaging`, `plugins/storage`, `plugins/task-manager`
- **PR:** [#2562](https://github.com/Prism-Shadow/penguin-harness/pull/2562)
- **Breaking:** archived Sessions refuse every start; archiving a Session at work needs `stop: true`

[Chinese](2026-12-22-session-states.zh.md)

A Session is attached (a person or a waiting command holds it), detached (it runs by itself) or archived (put away, and it does not run).

## Archiving

- Archiving a conversation that is working asks first. Once confirmed, its run, subagents and background commands stop, its pending approvals are denied, and its queued messages are dropped.
- An archived conversation refuses a message, a goal, a steer, a retry, a compaction, a model switch and a message to one of its subagents with `409 session_archived`, from the Web App, the CLI, the Agent API and workbenches alike. Reading, renaming, exporting and forking it still work.
- A scheduled task bound to an archived conversation skips its runs and says why in every list. It fires again at its next time after the conversation is unarchived; skipped runs are not made up.
- A chat app connected to an archived conversation gets an answer that says how to go on.

## Background chats

- **Settings › Background chats** lists the conversations a program opened (`penguin run`, scheduled tasks, the Agent API, workbenches), while they run and after they end. They used to be listed under **Archived chats**, which now holds only what a person archived.
- A background chat opens like any conversation, with a line above the composer and **Keep in sidebar**. The page keeps, archives and deletes chats one at a time or in batches.
- The **Storage** page's chat list filters by **Sidebar**, **Background** and **Archived**.
- The page list of the settings dialogs is wider, so that names such as **Background chats** and **Keyboard shortcuts** read in full.

## API and CLI

- `SessionInfo` carries `attachment` (`attached`, `detached`, `archived`), `category` (`active`, `background`, `archived`) and `heldBy`. The event `session_attachment` announces a change.
- `GET /api/sessions/:id/stream?hold=1&holder=<sessionId>` holds a Session while the stream is open. `penguin run` and `penguin session input` hold the Session they wait for.
- `GET /api/me/archived-sessions*` takes `list=background`, and `POST /api/me/archived-sessions/archive` archives a batch.
- `penguin run` prints `session <id>` before the reply. `penguin session ls -a` marks each Session `background` or `archived`.

## Compatibility

- Nothing on disk changes: the states are computed from the archive marks already stored. A conversation that is archived and still used by a bot, a scheduled task or a program stops answering until it is unarchived.
- `PATCH /api/sessions/:id {archived: true}` and the Workspace archive answer `409 session_running` for a Session at work unless the body carries `stop: true`.
- `SessionInfo.archived`, `category=archived` and `GET /api/me/archived-sessions` no longer include Sessions a program opened. Ask for `category=background` or `list=background`.
- Machines on an older version: see [Backward compatibility](2026-12-22-session-states-backward-compatibility.md).
