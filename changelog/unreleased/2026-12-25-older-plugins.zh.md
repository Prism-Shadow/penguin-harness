# 应用自身不再使用旧组件库

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `web`, `library`, `plugins`

[English](2026-12-25-older-plugins.md)

应用的所有界面、通知和表单现在都来自新组件库。应用中剩下的 `@prismshadow/penguin-ui` 只服务于用它构建的插件，并集中在一个文件夹里。

## 细节

- `packages/web/src/older-plugins/` 把应用的剪贴板、代码着色、文案、问题报告、通知和未保存提示交给这类插件，并在有界面的插件运行时加载旧组件库的样式，以及插件在 0.2.23 中可以写在自己元素上的工具类。这些插件照常工作。
- `@prismshadow/penguin-ui` 离开 import map 时，这个文件夹随之删除。
- `library/` 和 `plugins/` 下的包不再把旧组件库列为依赖。
