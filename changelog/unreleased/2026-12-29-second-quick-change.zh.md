# 连续两次快速修改列表时，第二次修改也会显示

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2584](https://github.com/Prism-Shadow/penguin-harness/pull/2584)

[English](2026-12-29-second-quick-change.md)

Agent 的插件等列表在短时间内连续修改两次时，页面可能停在第一次修改后的状态，重新打开才会更新。现在页面会再读取一次。回到之前打开过的页面时，超过两秒的内容也会重新读取。
