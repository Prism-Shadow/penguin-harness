# 启动过程中打开的页面会自动继续

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `server`
- **PR:** [#2353](https://github.com/Prism-Shadow/penguin-harness/pull/2353)

[English](2026-12-22-starting-page.md)

服务端还在启动时打开或刷新的页面，现在会在服务端就绪后自动打开原本要去的地址。此前是一张白页，只有一行「penguin-server is starting」，要自己刷新才会继续。

## 细节

- 页面只有一个标题和一句话，按浏览器语言显示中文或英文，按系统外观显示浅色或深色。它每两秒重新询问一次，不会在浏览器历史中留下记录。
- 只有浏览器打开页面时才会得到它。CLI、其他机器和 API 请求得到的仍是原来的短文本和 503。
