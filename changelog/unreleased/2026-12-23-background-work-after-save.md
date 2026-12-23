# Background work goes on as before after you save settings

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `platform`, `session`, `task-manager`
- **PR:** [#2423](https://github.com/Prism-Shadow/penguin-harness/pull/2423)

[中文版](2026-12-23-background-work-after-save.zh.md)

Subagents and commands that run in the background when you save settings now stay with their Session. Before this, the Session lost sight of them as soon as it ran or was opened on the new settings. This was so for saved model or provider settings, an edit of the Project's configuration file, a refreshed provider key, the hook switch, a reset of the agent's settings, and a plugin, hook or MCP server installed or removed.

- When such work ends, the main agent is told so once: a subagent that completed, failed or was stopped, and a finished background command. Before this, the notice was lost, and the agent could wait for it without end.
- When the main agent is idle, the Task that such a notice starts now runs with the settings saved since, for example a new API key. So does a subagent's next round, also when the main agent stops the subagent and gives it a new prompt in one call.
- A running command stays in the Session's process list, and the Session keeps its background mark. You can stop the command there, and the agent can read it, answer it and end it with `input_command`. Before this, it disappeared from the list and ran on unseen.
- A subagent that is still working can ask you for an approval. Before this, the question reached nobody, and the subagent waited without end.
- `penguin run`, `session input` and an Agent API caller that waits for the final answer now also wait for work that was started before such a save, and for the notice about a background command that you have just stopped.
- Ending a Session in the Task Manager also ends the commands that were started before a save. The commands it stops no longer start the Session again.
- When you choose another model because the Session's own was removed, and the switch fails, work that is still running goes on. Its notice arrives once the Session has a model again.
- An embedder that replaces a Session's Environment can pass on background work with the new optional members `handOver` and `takeOver` of `EnvironmentInterface`. `killBackgroundCommand` takes `quiet`, for a command whose end is not to be reported.

Two cases in which work still ends:

- A command that a subagent left running, for example a development server, ends when that subagent has finished and is released, as before. After a save, the finished subagent's page may no longer list the command in the meantime. A subagent's running commands also end when, after a save, the main agent stops that subagent and gives it a new prompt in one call; the subagent is not told.
- After a hot update to this version, the first setting you save ends the background work that was already running during the update, once for each Session. A command ends without a notice, and a subagent is reported as stopped. Work started after the update goes on as described above.
