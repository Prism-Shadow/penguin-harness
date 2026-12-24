# 设置：一页看清 Agent 可以做什么

- **Date:** 2026-12-24
- **Type:** feature
- **Scope:** `library/setting`, `library/sandbox`, `library/session`, `plugins/browser-automation`, `web`

[English](2026-12-24-settings-agent-permissions.md)

- 下一版设置新增「Agent 权限」页（仍在 `VITE_NEW_SETTINGS` 后面）。一张列表写明 Agent 在新对话里可以做什么：读取和修改工作区里、工作区外的文件，上网，运行命令。每种默认权限占一列，用勾、叉或「先问」回答。
- 管理员点一列就能选默认权限。页面上凡是放宽限制的改动都会先确认，并写明放开了什么：换成更宽的默认权限、关闭沙箱、保存更宽的预设表、去掉某个屏蔽路径、重新允许写临时文件夹。比较的是服务端此刻的设置，别的窗口刚改过也算在内。
- 其他人看到对自己生效的那一列，以及一句由谁决定的说明。
- 默认权限需要沙箱、却没有可用的后端时，页面最上方会提示所有命令都会被拒绝，并提供安装后端或重新检查的按钮。
- Agent 使用哪个浏览器、它操作时你能不能点、已配对的 Chrome，都放到了同一页。预设表、临时文件夹、屏蔽路径和沙箱后端收在「高级」里。
- 让 Agent 使用你自己的 Chrome，以及为所有人打开 Chrome 扩展连接，现在都会先确认；现有的设置页也一样。
- `GET /api/projects/:projectId/chat-defaults` 现在还会返回 `sandbox.refusesCommands`、`sandbox.closedTemp` 和 `sandbox.closedTempSupported`。
- 修复：链接或搜索结果指向折叠区里的设置时，页面现在会停在那一项；以前可能停在页面顶部。
- 应用里与沙箱相关的中文文案统一写作「沙箱」「临时文件夹」，不再混用「沙盒」「临时目录」。
