# 浏览器测试重新与当前应用一致

- **Date:** 2026-12-22
- **Type:** process
- **Scope:** `web`
- **PR:** [#2432](https://github.com/Prism-Shadow/penguin-harness/pull/2432)

[English](2026-12-22-browser-suite.md)

- 仍按旧版本编写的浏览器测试已更新到当前应用：会话列表分组、菜单与选择器、请求错误、压缩行、货币、思考等级、工作台设置、从机器卸载，以及停靠面板。
- `page-workspace.spec.mjs` 删除了「应用」下终端行的测试，会话的终端不再列在那里；`outline.spec.mjs` 中的标题固定检查交由 `sticky-rows.spec.mjs` 负责。
- `scroll-follow-bounce.spec.mjs` 的回复会持续输出到测试读取完成为止；读取剪贴板的测试会等待复制完成。
- `api-socket.mjs` 可以应答和延迟页面通过 API socket 发出的调用；`packages/web/e2e/README.md` 说明了编写测试时应用的哪些行为需要考虑。
