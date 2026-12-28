# 目标受阻即停，无人值守时的拒绝如实说明

- **Date:** 2026-12-28
- **Type:** fix
- **Scope:** `core`, `library/session`, `plugins`, `docs`
- **PR:** [#2576](https://github.com/Prism-Shadow/penguin-harness/pull/2576)

[English](2026-12-28-blocked-and-unattended.md)

只有用户才能推动的目标，现在在卡住的那一轮就结束；因 Session 无人值守而被拒绝的工具调用，不再写成「被用户拒绝」。

## 目标模式

- 在用户或外部情况改变之前，已没有任何有用的事可做时，模型立即置 `blocked`。此前要求同一阻塞连续出现三轮。
- 困难、缓慢或不够清楚的工作不算受阻：模型须先尝试其他办法。等待自己启动的后台工作同样不算。
- 每一轮的消息写明当前是第几轮，以及目标在第几轮之后被截断（100）。
- 完成审计不变。

## 无人值守时的拒绝

- 在无人值守的 Session（组织的工位会话与工单会话）中，需要人批准的调用会得到专门的 `aborted` 输出，写明没有人看过或决定过它。调用仍然当场拒绝，`approval_decision` 仍记录 `deny`。
- `ApproveFn` 可用 `"unattended"` 回答这种情况。只返回 `"allow"` 或 `"deny"` 的回调无需改动。未注入回调的运行得到同样的输出。
- `company-employee` 技能不再纠正旧文案。
- `company-employee` 技能同时更正了技能更新的说明：服务器只记录存在更新，由人来安装。
