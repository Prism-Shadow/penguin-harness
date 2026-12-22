# 拖动侧边栏或侧边面板时，对话内容不再逐帧重绘

- **Date:** 2026-12-22
- **Type:** perf
- **Scope:** `kit`

[English](2026-12-22-conversation-moves-without-redrawing.md)

在对话旁边拖动侧边栏或侧边面板的边缘时，每一帧的开销更小。拖动时对话会随之轻微移动，此前每移动一步都要把可见的文字全部重绘一遍。

## 细节

- `MessageScrollerContent` 现在以自身为参照绘制各行。焦点环、边距标记等画在对话列之外的内容不会被裁掉。
