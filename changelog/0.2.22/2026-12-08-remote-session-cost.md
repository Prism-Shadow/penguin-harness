# A conversation on a machine shows the cost that machine bills

- **Date:** 2026-12-08
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2081](https://github.com/Prism-Shadow/penguin-harness/pull/2081)

[中文版](2026-12-08-remote-session-cost.zh.md)

The cost in the header of a conversation running on a machine now settles on the figure the machine records and prices, the same one `penguin cost` on that machine reports. The header asked this server for the Session's usage, which records none for a Session on a machine, so it kept its own running estimate at the stored rate. Under a price that changes by the hour, such as DeepSeek's off-peak half price, that was about twice the bill. The details popover's Token breakdown and cost parts are read from the machine too.
