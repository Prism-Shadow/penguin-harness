# 向缺少插件的 Agent 提议安装

- **Date:** 2026-12-30
- **Type:** feat
- **Scope:** `library/session`, `library/plugin`, `library/setting`, `packages/web-plugin`, `packages/web`, `packages/server`
- **PR:** [#2610](https://github.com/Prism-Shadow/penguin-harness/pull/2610)

[English](2026-12-30-plugin-offers.md)

- **输入框上方。** 插件可以填写新插槽 `ChatModule.pluginOffers`。对话页据此向两类 Agent 提议安装：早于 Project 得到该插件的，和装有它所取代的 Skill 的。提示说明有什么变化、会添加或替换哪个技能。「添加」或「替换」只改动这个 Agent，「暂不」则不再提示。点击之前不写任何文件。
- **替换技能是一步。** 先把旧技能存为 Agent 目录 `snapshots/` 下的 zip，再安装插件，最后才移除旧技能。安装被拒时旧技能保留。用户改过的技能会在提示里说明，替换后的消息给出 zip 的位置，可在技能页导入恢复。
- **API。** `POST …/agents/:agentId/plugins` 接受 `replaces`，应答 `replaced`；`GET …/agents/:agentId/plugins` 应答 `newerPlugins`；`GET …/skills/:name/digest` 用来分辨改过的与发布的技能。
