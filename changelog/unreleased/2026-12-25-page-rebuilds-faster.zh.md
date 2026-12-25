# 应用页面修改后更快就绪

- **Date:** 2026-12-25
- **Type:** perf
- **Scope:** `workbench`

[English](2026-12-25-page-rebuilds-faster.md)

Agent 修改应用页面后，使用组件库的页面编译时间缩短四成多，较早的页面缩短约四分之一。只要服务器的类型文件没有变化，编译器就不再重新查找它们之间的引用关系。
