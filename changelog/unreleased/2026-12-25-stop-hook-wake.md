# Stop hooks can ask to be asked again, and give subagents a Workspace

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `core`, `library/platform`, `library/session`, `server`, `docs`
- **PR:** [#2540](https://github.com/Prism-Shadow/penguin-harness/pull/2540)

[中文版](2026-12-25-stop-hook-wake.zh.md)

The answer of a stop hook has two new optional fields.

`wake_after_s` asks the Session to consult the hook again after that many seconds if it is still idle by then. The hook is told so with `"wake": true` on stdin. Until now a hook was consulted only at the end of a Task, so a flow that waited for background work could not notice that nothing moved any more. A `continue` starts a Task; any other answer leaves no Task, asks no model and does not mark the Session as active. A message or a background report starts a Task as before, and that replaces the wait. The Session keeps the wait between 10 seconds and 1 hour, and stops after 20 such asks in a row with nothing else in between. The wish is kept in the Session's scratchpad, so after a server restart the hook is asked once the Session is opened again. A caller that waits for one final answer, such as `penguin run` or the Agent API, also waits while a hook wants to be asked again.

`subagent_workspace`, together with `continue`, names the folder in which the subagents of the next Task work. Only an existing folder inside the Session's scratchpad is accepted, judged by its real path. With any other folder the `continue` is recorded with the reason and not run. Sandbox policy, approvals and permissions of the subagents stay as they were, and so does the agent's Memory of the Session's Workspace.

Hooks that use neither field behave as before.
