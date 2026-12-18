# Background subagents report back after a server restart

- **Date:** 2026-12-18
- **Type:** fix
- **Scope:** `amsp`, `core`, `library/trace`, `library/platform`, `library/session`, `web`, `cli`
- **PR:** [#2312](https://github.com/Prism-Shadow/penguin-harness/pull/2312)

[中文版](2026-12-18-subagent-restart-recovery.zh.md)

A subagent can now be recovered from Traces alone. Before this fix, a server restart lost the completion report of a background subagent: the report was still running or was waiting in memory, and the parent waited forever. The subagents chip also showed the child as running. Now, when the parent Session loads again, it reads from its own Trace which children it still believes are running. For each child that is no longer running, it reports how that child's last round ended, read from the child's Trace. A round that finished reports its answer. An interrupted round says it was interrupted, that input not yet delivered to it was dropped, and how to continue it with `input_subagent`. The report is written to the Trace when it is delivered, so it is never sent twice. A `subagent_id` handed back before a restart still reaches the same child Session afterwards.

The subagent row in the conversation, the agents panel and its call graph now mark a subagent as running only while the server reports it running. A child that a restart cut off no longer shows as running, whatever the parent's earlier messages said about it.

A run that a server shutdown stops (a restart, an update or a stop), in the main session or in a subagent, is now recorded with its own abort cause, `server_shutdown`, and the conversation shows it as "[Aborted]: server restarted" instead of "aborted by user". The recovered report of such a subagent says that the server restarted. The new code is an addition to the AMSP `ErrorCode` list: the Web App and the CLI now show any abort cause they do not know as a plain interruption: its message still shows, the raw code never does. Traces written before this change are left as they are, so a run that an earlier restart stopped still reads "aborted by user".
