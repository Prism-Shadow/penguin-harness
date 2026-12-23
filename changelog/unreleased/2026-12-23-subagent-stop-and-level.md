# The agent learns that you stopped its subagent, and a subagent keeps its thinking level

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `platform`, `trace`, `session`, `task-manager`, `docs`
- **PR:** [#2416](https://github.com/Prism-Shadow/penguin-harness/pull/2416)

[中文版](2026-12-23-subagent-stop-and-level.zh.md)

- When you stop a subagent whose result the main agent waits for, the main agent is now told "stopped by the user", as it is for a stopped background command: inside the running Task, or by a new one when the Session is idle. Before this, it was not told and could wait for a result that never came. It is told once: a call that waits on the subagent says so in its result, and there is no second notice. The same holds for a stop from another Session, which reads "stopped by another Session".
- After a server restart, a stop that was not yet delivered reads the same, where the Trace shows that it was the user's. A Trace that cannot tell a stop from a restart still says that it was one of the two.
- A subagent that ends in the very moment you move the main agent's wait for it to the background, or the main agent sends it a message, is reported once, not twice.
- A stop by the main agent itself stays silent, also when the server restarts before the subagent has come to its end. Ending a Session from the Task Manager does not start it again to report the subagents that ended with it.
- A subagent that was released, or whose server restarted, now goes on at the thinking level of its last request, or at the one you picked for it in the panel since. Before this, it went on at the level its Agent is configured with. If its model was changed since, the level is the one the new model uses for it. Subagents from before the update to 0.2.23 are the exception: that update stored their Agent's level for them, so they go on at it unless you pick another.
