# Web App: history loads by itself up to about 16 MB, then on Load earlier

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `web`, `session`
- **PR:** [#2212](https://github.com/Prism-Shadow/penguin-harness/pull/2212)
- **Issue:** [#2197](https://github.com/Prism-Shadow/penguin-harness/issues/2197)

[中文版](2026-12-14-history-browser-byte-cap.zh.md)

After the first paint, the Web App loaded older history windows until 20 Tasks were on screen. A window from the middle of a Task too large for one page counts no Task, so a conversation of one very long Task was loaded into the page whole, 4 MiB at a time. The page now also stops loading by itself once the history on screen weighs about 16 MB (`HISTORY_AUTO_LOAD_BYTES`), counting every window by its bytes.

## Details

- The backfill after the first paint, and scrolling near the top, stop at that size while older history remains (`older.held`).
- The top of the conversation then shows 「加载更早的内容」 (Load earlier). Each press loads the window before.
- History windows now carry their size (`HistoryWindow.bytes`, from the stream's `page` event).
