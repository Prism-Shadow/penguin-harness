# 插件源与模块请求在插件市场里打开

- **Date:** 2026-12-24
- **Type:** feature
- **Scope:** `library/plugin`, `library/setting`, `web`

[English](2026-12-24-market-sources-and-requests.md)

以前，管理员要到设置里管理插件源和服务端模块请求，离它们所属的市场很远。现在两者都从市场的“更多”菜单打开，返回时市场保持离开时的样子。

## 细节

- “更多”菜单显示有多少请求等待处理，插件上方的提示也照常显示。
- 地址是 `/plugins?view=sources` 和 `/plugins?view=requests`。成员打开时看到的是市场。
- 添加来源时的提醒与确认和以前一样。设置里不再有这两个页面。
