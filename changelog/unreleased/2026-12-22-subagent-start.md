# Subagents start faster, and take messages while they start

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `core`, `docs`
- **PR:** [#2370](https://github.com/Prism-Shadow/penguin-harness/pull/2370)

[中文版](2026-12-22-subagent-start.zh.md)

- Creating a Session, resuming one and starting a subagent take less than half the time they took before. Agent State files are still read each time a model context opens, so an edit reaches the next context and the next subagent. A `system_config.yaml` or `SKILL.md` whose text has not changed is no longer parsed again, independent files are read side by side, and Skill icons are no longer read for the prompt.
- A message to a subagent that is still starting (for example, while its MCP Servers connect) is now delivered at its first step. Before this, `input_subagent` failed and asked the model to poll first, and the subagents panel reported the subagent as busy. A message that arrives just as the subagent finishes its work is now run in the same round, which still reports once. If the subagent fails before its model gets such a message, the failure names the message. When a person started that round from the panel, the message opens the next round instead.
- A resumed subagent has the same tools it was started with. Before this, it came back with `run_subagent` and `input_subagent`, which let it start subagents of its own.
- Resuming a subagent whose Agent was deleted now fails and no longer creates the Agent's directory again.
- When all 8 subagent slots are taken, a new subagent takes the slot of the idle one used least recently. Before this, it took the slot of the one that was started first, even if that one had just been messaged.
