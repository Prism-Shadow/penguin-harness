# A chat on another machine shows and changes the settings of its own Agent

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `session`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2466](https://github.com/Prism-Shadow/penguin-harness/pull/2466)

[中文版](2026-12-24-machine-agent-settings.zh.md)

In a conversation that runs on another machine, the message box took the Agent's thinking level and compaction threshold from the Agent of the same id on this server. Changing the threshold there changed the wrong Agent: this server's got the new value, and the one at work kept its old one. Both settings are now read from and written to the machine the conversation runs on. Moving between a chat here and one on a machine never shows the other Agent's values, and while the machine is out of reach the box shows none of this server's in their place.
