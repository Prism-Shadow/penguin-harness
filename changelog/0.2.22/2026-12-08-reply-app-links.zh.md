# 回复里指向 App 自身页面的链接原地打开

- **Date:** 2026-12-08
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2086](https://github.com/Prism-Shadow/penguin-harness/pull/2086)

[English](2026-12-08-reply-app-links.md)

对话里指向 App 任一页面的链接，现在经 App 自身的导航原地打开该页面，并保留查询参数与锚点。此前只有指向对话（`/chat/<id>`）与公司模式（`/org…`）的链接如此；其余站内地址——例如 LLaMA-Factory Skill 启动训练后写出的工作台任务链接（`/app/<project>/<agent>/llamaboard/main?at=…`）——被当成 Workspace 之外的文件路径，点击没有任何反应。

## 细节

- 链接是否指向 App 的页面，按路由挂载的实时页面表判断，插件与服务端贡献的页面一并计入，新增页面无需改动此处。只有首页兜底路由能匹配的地址不算页面。
- Session 的 Workspace 内的绝对路径仍在文件浏览面板中打开，即使有页面与它形状相同。Workspace 之外、又不指向任何页面的绝对路径仍然不响应，外部链接仍在新标签页打开。
