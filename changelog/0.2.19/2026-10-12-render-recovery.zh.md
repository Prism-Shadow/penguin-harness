# 渲染失败后仍保留恢复入口

- **Date:** 2026-10-12
- **Type:** fix
- **Scope:** `web`
- **PR:** [#1055](https://github.com/Prism-Shadow/penguin-harness/pull/1055)

[English](2026-10-12-render-recovery.md)

应用在路由错误边界外只挂载一个命令面板。路由失败后仍提供重新加载与版本历史。整页workflow向共享面板登记退出动作；面板沿用可改绑快捷键，在对话框上方仍可打开。

## 安全模式与启动恢复

安全模式按标签页保存，支持`?safe`，禁止workflow贡献请求与frame显示，可从标记或面板退出。模块化适配还清空页面、公司页面、会话surface与quick start。启动失败保留恢复面板。面板默认键改为Mod+Shift+KeyP，保留用户改绑；Firefox可能将此键用于隐私窗口。
