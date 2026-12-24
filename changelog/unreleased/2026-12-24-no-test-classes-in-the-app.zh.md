# 应用的样式表不再带上测试里的类名

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `packages/web`

[English](2026-12-24-no-test-classes-in-the-app.md)

Tailwind 之前也会读取 Web App 的测试和浏览器测试，只在测试里出现的类名因此进了每个人都要加载的样式表。现在不再带上它们，改动测试也不会再改变应用。界面外观没有变化。
