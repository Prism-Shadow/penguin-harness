# Frost 的 macOS 侧边栏透出更多桌面

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `ui`, `kit`, `web`

[English](2026-12-22-sidebar-material-tone.md)

在 macOS 上使用 Frost 主题时，侧边栏在浅色和深色模式下都比原生侧边栏更能透出窗口后面的桌面。macOS 只在窗口拥有焦点时透出桌面，其他窗口的材质是一种固定的灰色。

## 细节

- Frost 铺在材质上的填充色不透明度从 60% 降到 45%。
- 材质启用时，次要文字在浅色模式下加深一级，在深色模式下提亮一级，因此在任何桌面上都能看清。主题包可以用新的 `--ui-shell-fg-muted-vibrant` Token 设置这种文字颜色。
- 对话列表滚动时，固定在顶部的文件夹行不再在材质上显示为一条更亮的色带。
- 不透明的侧边栏没有变化：包括浏览器、Windows 和 Linux、开启“减少透明度”时，以及 Primer、Console 和 Doodle 主题。
