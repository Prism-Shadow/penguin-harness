# A chat on another machine shows and changes the settings of its own Agent

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `session`

[中文版](2026-12-24-machine-agent-settings.zh.md)

In a conversation that runs on another machine, the message box took the Agent's thinking level and compaction threshold from the Agent of the same name on this server. Changing the threshold there wrote to this server's Agent too, while the one at work kept its old value. Both are now read from and written to the machine the conversation runs on, Undo included.

- Moving between a chat here and one on a machine never shows the other Agent's values, not even for a moment.
- While the machine is out of reach, the box shows what it last said, or nothing, and a change fails with an error. Its values are read again as soon as it is back.
