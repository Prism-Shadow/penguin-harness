# 应用的样式表不再带上旧组件库的类

- **Date:** 2026-12-25
- **Type:** perf
- **Scope:** `web`, `ui-gallery`

[English](2026-12-25-older-utilities.md)

应用的样式表小了 42 KB（压缩传输时小 6.3 KB）。 用 `@prismshadow/penguin-ui` 构建的插件外观不变：它们会随该组件库的其他样式一起加载这些类。

## 细节

- `packages/web/src/older-plugins/older-utilities.css` 把旧组件库的类和应用的类按同一顺序放在一起，所以 `sm:px-4` 仍然优先于 `px-2`。只有这类插件运行时才会加载它。
- 组件展示站的两个内嵌页面改为自行扫描 `packages/ui/src`，外观保持不变。
