# 各处的指引改用新设置的页面名称

- **Date:** 2026-12-24
- **Type:** docs
- **Scope:** `docs`, `web`, `library/setting`, `library/session`, `plugins`, `browser-extension`

[English](2026-12-24-settings-new-names.md)

- 文档的「设置」一页按八个页面重写，并写明已经不在设置里的选项现在在哪里；「更新」一页也按现在的应用改写。
- 文档里关于 Agent、模型、插件和侧边栏的几页，写明了现在怎样提示有更新、点哪个按钮更新、怎样新建定时任务，以及审批模式现在的名称。
- 文档的「Agent」一页按现在的样子写明 Agent 的页面、它的各个部分、密钥和 Agent 列表，指向它的各页也用同样的名称。中文文档把你在 PenguinHarness 的登录身份一律称为「账户」。
- 应用、`penguin` 命令和插件的提示，以及插件的 Skill 和其他文档页，都指向设置现在所在的位置。
- 文字把人指向设置里不存在的页面或卡片时，`node scripts/check-settings-names.mjs` 会失败；文档的测试会运行它。
- 设置的搜索只在选项确实位于插件自己的页面时才写出插件名称；「系统权限」不再单独列为一项设置，搜它会找到通知开关。
