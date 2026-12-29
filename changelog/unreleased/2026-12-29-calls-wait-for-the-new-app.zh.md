# 启用或停用插件时打开的页面能完整加载

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `server`
- **PR:** [#2584](https://github.com/Prism-Shadow/penguin-harness/pull/2584)

[English](2026-12-29-calls-wait-for-the-new-app.md)

安装或移除插件的服务端模块时，服务器会重启各个模块，需要一秒或更久。这时打开的页面会收到错误，重新加载之前一直不恢复。现在，模块恢复运行后，这些请求会立即得到回应。等待超过 10 秒的请求仍会像以前一样报错。
