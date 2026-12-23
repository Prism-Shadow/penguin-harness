# 向后兼容

- **Date:** 2026-12-23
- **Type:** feat
- **Scope:** `web`, `server`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[English](2026-12-23-backward-compatibility.md)

## 早于 Floe 创建的 Agent

- **旧形态：** 在所属 Project 得到 Floe 之前创建的 Agent 没有 `floe` 技能，因此不会写 Floe 界面块，其余一切照旧。
- **提议什么、向谁提议：** 它的对话页提议添加 Floe，打开该对话的每位 Project 成员都会看到。只有运行本版本的服务端上的 Agent 才会收到提议。
- **不点击时有什么变化：** Agent 上没有任何变化。「添加」在该 Agent 上安装插件；「暂不」在账号偏好的 `noticesDismissed` 里增加一条记录。
- **用户需要动手吗：** 不需要。拒绝提议的 Agent 保持原样，随时可在插件页安装 Floe。
- **何时可以移除：** 建议在下一个大版本（1.0）移除，与它读取日期所依据的「预装模块一次性列出」一起。由准备 1.0 的人移除 Floe 对 `ChatModule.pluginOffers` 的贡献；若有其他插件使用，插槽保留。
