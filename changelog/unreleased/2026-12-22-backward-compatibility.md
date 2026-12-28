# Backward compatibility in this batch

- **Date:** 2026-12-22
- **Type:** process
- **Scope:** `session`, `server`

[中文版](2026-12-22-backward-compatibility.zh.md)

The compatibility of [the subagent approval mode](2026-12-22-subagent-approval-mode.md) and of [scheduled tasks kept to days of the week](2026-12-25-schedules-in-words.md) is recorded here once.

## Subagent Sessions stored without their parent

Up to 0.2.23, `web.db` stored a subagent's Session as `allow-all` and did not say which Session spawned it. The table gains a nullable `parent_session_id` column, and no stored approval mode is rewritten. When such a Session is first opened, sent a Task, copied or given a mode, `SessionManager.withParent` looks for the Session of the same Project and Workspace whose Trace records the spawn, and stores its id. From then on the subagent's Session is never looser than that parent. Nothing looks for it earlier: a list of Sessions reads no Trace, and shows such a Session as asking until then.

If no Session records the spawn, for example because the parent was deleted with its Agent, the stored parent is empty and the Session asks before every tool call. Setting a mode on it makes it go by that mode.

An earlier version opening the same `web.db` ignores the column and reads the stored `allow-all`, as it did before.

## Scheduled tasks kept to days of the week

After going back to 0.2.23 or earlier, a task with `days`, "on weekdays" for example, runs every day: these versions ignore the key. Turn such tasks off before going back. The files stay as they are, and the current version goes by `days` again.

## Scope

Every data root a server opens, each machine's own included.

## What you need to do

Nothing.

## Lifetime

Until 1.0. Whoever prepares 1.0 removes `withParent` from `library/platform/src/session-manager.ts` with its callers in the Session routes, `Traces.spawnerOf`, `SessionsRepo.possibleParents` and the mode `SessionService.toInfo` shows for an unknown parent, and writes a migration that sets the empty parent on the subagent rows that still have none. The column stays.
