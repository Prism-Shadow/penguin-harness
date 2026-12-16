# Web App：自动载入的历史以约 16 MB 为限，之后按「加载更早的内容」载入

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `web`, `session`
- **PR:** [#2212](https://github.com/Prism-Shadow/penguin-harness/pull/2212)
- **Issue:** [#2197](https://github.com/Prism-Shadow/penguin-harness/issues/2197)

[English](2026-12-14-history-browser-byte-cap.md)

首屏之后，Web App 会向前续取历史窗口，直到屏上有 20 个 Task。从一个大到一页放不下的 Task 中途开始的窗口不计 Task，于是只有一个超长 Task 的对话会被整段载入页面，每次 4 MiB。现在屏上的历史达到约 16 MB（`HISTORY_AUTO_LOAD_BYTES`，每个窗口按字节计）时也停止自动载入。

## 细节

- 首屏后的续取与上滚到顶部的续取，在仍有更早历史时到此为止（`older.held`）。
- 对话顶部随即显示「加载更早的内容」，每按一次取前一个窗口。
- 历史窗口带上自身大小（`HistoryWindow.bytes`，取自历史流的 `page` 事件）。
