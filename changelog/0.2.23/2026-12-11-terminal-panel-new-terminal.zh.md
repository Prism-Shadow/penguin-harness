# 命令行终端面板：没有终端时只显示一个「新建终端」按钮，无论从哪里打开

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `terminal`, `web`
- **PR:** [#2158](https://github.com/Prism-Shadow/penguin-harness/pull/2158)

[English](2026-12-11-terminal-panel-new-terminal.md)

经会话工具入口打开的命令行终端面板，在最后一个终端关闭或退出后，原先只剩一条空标签条和一片空白。现在任何没有终端的终端面板都与浏览器面板没有标签页时一样：标签条收起，面板中央只有一个「新建终端」按钮，点击后在该对话的 Workspace、该对话所在的机器上新开一个终端。
