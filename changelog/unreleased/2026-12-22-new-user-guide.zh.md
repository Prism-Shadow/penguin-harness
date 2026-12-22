# 新用户的六步引导

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `plugins`, `web`, `server`, `ui`
- **PR:** [#2355](https://github.com/Prism-Shadow/penguin-harness/pull/2355)

[English](2026-12-22-new-user-guide.md)

页面右下角的一张小面板带新账号走完最初的六步：设置模型、发出第一条消息、运行第一次自进化、安装第一个小应用、修改第一个插件、连接远程消息应用。它是预装插件 `getting-started`。

## 用户看到什么

- 一次展开一步：名称、一句说明、一个按钮与「跳过」。按钮打开做这一步的地方，消息已写好或面板已打开；发送、安装与付费都由用户在那里自己点。
- 服务端查得到做过了，这一步才打勾，在引导之外完成的也算。按按钮不会打勾。
- 自进化在后台运行：该步写明正在运行并带到那个对话，这期间可以做后面的步骤；结束后写出结果（已进化、保持原样、已退回）。没有 `evolve` 插件时没有这一步。
- 面板可以折叠成写着进度的小标，例如「2/6」，也可以一次点击关闭，两者随账号保存。它不遮输入框、审批、进度卡片与下载面板；放不下时折叠。
- 「设置 › 新手引导」列出各步并可以重新显示。全部做完或跳过后说一句话，此后不再自己出现。
- 已经用过产品的账号不会被打开。带新账号设置第一个模型期间，模型设置弹窗不自行打开；插件停用时弹窗照旧。

## 对插件作者

- 新槽 `WebAppModule.firstRunGuides`：插件说明自己是否正在带用户完成首次使用（`pending`、`active`、`idle`），应用自己的首次弹窗让它先说话。
- `@prismshadow/penguin-web-plugin` 新增能力：`openChat`（打开写好消息、选好 Skill 与输入框模式的新对话）、`openModelSetup`、`useCurrentProject` 与 `usePageCorner`（小面板在页面角落能站在哪里而不遮住任何东西）。
- `@prismshadow/penguin-ui` 新增组件：`GuidePanel`、`GuidePill`、`GuideClosing`，画廊有对应演示板。
