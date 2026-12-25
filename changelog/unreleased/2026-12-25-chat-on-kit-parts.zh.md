# 对话页改用组件库自己的部件

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `web`, `kit`

[English](2026-12-25-chat-on-kit-parts.md)

- 对话页的顶栏、详情、Dock、输入框，以及机器离线时文件面板上的提示层，改用组件库的部件，不再为单个页面单独画。新增部件：`IconText`、`CoveredPane`、`SortableDropLine`、`ChatHeaderStats`、`ChatHeaderFind`、`MessageScrollerNotice`、`AttachmentProgress`、`PromptInputCover` 和 `DockTabAction`；`AgentAvatar` 新增与文字同高的 `xs` 尺寸。
- 对话所在的机器离线时，提示显示在输入框原来的位置，页面上不再多一条横线。
- 上下文面板的高度与内容一致：排行较短时下方不再留空，在工具和文件之间切换时也不再跳动。
