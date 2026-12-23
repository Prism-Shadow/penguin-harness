# 钩子命令可以等待一个文件，Goal 插件的 stop 钩子只在有目标时启动

- **Date:** 2026-12-23
- **Type:** feature
- **Scope:** `core`, `library/plugin`, `plugins/goal`, `plugins/agent-development`
- **PR:** [#2409](https://github.com/Prism-Shadow/penguin-harness/pull/2409)

[English](2026-12-23-hook-start-condition.md)

钩子包 `hooks.json` 中的命令可以带 `when`，声明启动其脚本的前提。条件由 harness 自行检查，因此无事可做的钩子不再花费一个 Node 进程。

## 细节

- `"when": { "scratchpad_file": "GOAL.json" }` 表示只有该路径存在于 Session 的 scratchpad 目录时才启动脚本。三个钩子点都可以使用，每次在即将启动前查找。没有启动的命令按无意见处理，不留记录。
- 不带 `when` 的命令照常运行；harness 读不出、不认识或无法查找的 `when` 同样照常运行。zip 导入会拒绝不是对象、或路径走出 scratchpad 的 `when`。
- 本版本不认识的条件原样保留在已安装的 `hooks.json` 中，从插件安装与从 zip 导入相同。认识它们的后续版本无需重新安装即可使用。
- Goal 插件的 stop 钩子使用了它：从未有过目标的 Session，Task 结束时不再启动 Node，节省 30 至 50 ms。
- 已安装 Goal 插件的 Agent 在插件更新到 `2026.12.23.1` 之前沿用旧清单；两个版本的行为相同。
- 旧版 harness 忽略该字段，仍在每个 Task 结束时启动脚本，与原来一样。
- Agent Development 插件的 `agent-initialization` Skill 说明了该字段，版本为 `2026.12.23.1`。
