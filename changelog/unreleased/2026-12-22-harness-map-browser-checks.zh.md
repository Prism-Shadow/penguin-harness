# CI 开始运行 Harness Map 的浏览器检查

- **Date:** 2026-12-22
- **Type:** process
- **Scope:** `ci`, `landing`
- **PR:** [#2405](https://github.com/Prism-Shadow/penguin-harness/pull/2405)

[English](2026-12-22-harness-map-browser-checks.md)

修改 landing 的代码、UI 包或地图内容的 PR，现在会在 Linux 的 Chromium 里跑一遍 Harness Map，就在原本测试 landing 的那个任务中。

## 细节

- 检查以 1920、1440、1024 和手机宽度、中英文两种语言测量整页：每条线都必须连到它的功能和条目，文字不能被截断、遮挡，也不能被线穿过。检查还会用鼠标、键盘和地址走一遍页面。
- 一项测试用仓库本身核对页面：它提到的地方都存在，每个功能都有为它做的条目，例子的每一步都能在页面上标出来。
- 只改博客文章、文档或其他包时不会触发。
- 手动运行同一组检查：`pnpm --filter @prismshadow/penguin-landing test:e2e:map`。
