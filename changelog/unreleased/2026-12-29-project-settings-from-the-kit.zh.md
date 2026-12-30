# Project 设置与新建 Project 对话框改用新组件库

- **Date:** 2026-12-29
- **Type:** refactor
- **Scope:** `project`, `setting`, `web`
- **PR:** [#2586](https://github.com/Prism-Shadow/penguin-harness/pull/2586)

[English](2026-12-29-project-settings-from-the-kit.md)

Project 设置与新建 Project 对话框是首批用 `@prismshadow/penguin-kit` 绘制的页面。设置项和保存的内容与以前相同，安全策略的用法有下列变化。

## 细节

- 安全策略中，规则的开关立即生效，以前要点「保存」才生效。编辑、添加和删除规则仍然要点「保存」；只有存在待保存的内容时才会出现「保存」。
- 每条规则用一句话说明它拦下什么，下方附一条示例命令；点规则名称后的「?」可以看到规则的标识名（审批请求里显示的就是它）和正则表达式，普通成员也能看。规则在同一页里分组列出，不再是分页的表格。
- 如果某条规则的正则表达式导致服务器拒绝保存，原因会显示在那条规则的行里。
- 「多模态模型」页的每一行都有图标，表示模型的用途。
