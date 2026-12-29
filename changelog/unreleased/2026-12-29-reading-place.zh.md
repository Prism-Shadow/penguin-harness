# 上方图片加载完成时，不再把你带回对话末尾

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `library/session`
- **PR:** [#2584](https://github.com/Prism-Shadow/penguin-harness/pull/2584)

[English](2026-12-29-reading-place.md)

在对话中稍微向上滚动后，如果上方的图片加载完成，或对话内容变短，界面会误以为你要回到末尾，重新跟随最新文字。现在会停在你阅读的位置，直到你自己滚动到末尾。
