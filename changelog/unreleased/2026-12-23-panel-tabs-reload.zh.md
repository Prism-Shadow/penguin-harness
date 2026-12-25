# 重启后，面板的标签页都会回来

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2522](https://github.com/Prism-Shadow/penguin-harness/pull/2522), [#2345](https://github.com/Prism-Shadow/penguin-harness/pull/2345)

[English](2026-12-23-panel-tabs-reload.md)

以前刷新或重启后，对话的面板里只剩最前面的一个标签页。现在所有标签页都会回到原来的位置：文件、终端、Trace、应用和应用中心，右侧和底部都一样。最前面的标签页立即加载，其余的等你点到时再加载。如果应用已经不在，或终端已经结束，标签页会直接说明。切换到别的项目再回来，标签页也还在原来的对话里；两个窗口不会再互相覆盖，删除对话时也会一并忘掉它的标签页。
