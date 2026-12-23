# 页面标题区只在放不下时才收起按钮

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `packages/kit`, `packages/web`, `library/agent`, `library/model`, `library/organization`, `plugins/task-manager`

[English](2026-12-23-header-keeps-what-fits.md)

在面板或较窄的窗口里，页面标题区以前低于某个固定宽度就把次要按钮收进“…”菜单，即使这一行还放得下，例如对话旁边的应用中心里的“新建分组”。现在每个页面的标题区都会测量按钮的宽度，和窗口顶栏原来的做法一样：放得下时按钮排在标题旁边；放不下时移到标题下方，搜索框单独占一行；仍然放不下的按钮才收进菜单。在手机上，标题较短时，单个按钮也会留在标题旁边。

- 拖动面板边缘时，标题区只在经过所需宽度时变化一次；折叠侧边栏时立即变为最终的样子。
- **Kit：** `PageHeader` 不再接受 `collapseBelow`。直接去掉这个属性即可，不需要改用别的设置。
