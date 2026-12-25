# 页面留在它所在的面板里

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2522](https://github.com/Prism-Shadow/penguin-harness/pull/2522), [#2383](https://github.com/Prism-Shadow/penguin-harness/pull/2383)

[English](2026-12-23-page-keeps-its-panel.md)

把应用中心或某个应用移到对话的底部面板后，一点击它就会跳回右侧面板，而且这次点击不起作用。现在，页面会留在它所在的面板里，刷新后也一样，从应用中心打开的应用也会出现在应用中心所在的面板。只有页面还没有位置，也不知道是从哪里打开的，才会出现在右侧。两个面板里各有一个页面时，两个都会显示；以前没有在用的那个面板是空的。
