# 工作台页面可以使用新版组件库

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `kit`, `workbench`, `web`, `ui`

[English](2026-12-25-kit-in-workbench-pages.md)

Agent 用 TSX 编写的页面可以导入 `@prismshadow/penguin-kit`，也就是应用本身使用的组件；图标来自 `lucide-react`，图表来自 `recharts`。使用 `@prismshadow/penguin-ui` 的页面保持不变。

## 细节

- 组件库的样式、主题、语言、工具提示和 `toast()` 会自动为页面准备好，页面里不用写代码。
- 页面文件里的 Tailwind 类名在工作台加载时编译。
- 每次加载都会按组件库的类型检查页面的属性。
- 页面只加载用到的组件和图标。
