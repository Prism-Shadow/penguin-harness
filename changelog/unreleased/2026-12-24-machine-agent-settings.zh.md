# 其他机器上的对话显示并修改它自己的 Agent 的设置

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `session`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2466](https://github.com/Prism-Shadow/penguin-harness/pull/2466)

[English](2026-12-24-machine-agent-settings.md)

对话运行在其他机器上时，输入框显示的思考等级和压缩阈值取自本服务器上同 id 的 Agent。在那里修改阈值，改到的是错误的 Agent：新值写进了本服务器的 Agent，真正在工作的那个仍是旧值。现在两项设置都从对话所在的机器读取，并写入那台机器。在本机对话与其他机器上的对话之间切换时，不会显示另一个 Agent 的值；机器连不上时，也不会拿本服务器的值顶替。
