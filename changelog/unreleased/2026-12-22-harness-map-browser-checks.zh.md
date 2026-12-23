# CI 开始运行 Harness Map 的浏览器检查

- **Date:** 2026-12-22
- **Type:** process
- **Scope:** `ci`, `landing`
- **PR:** [#2405](https://github.com/Prism-Shadow/penguin-harness/pull/2405)

[English](2026-12-22-harness-map-browser-checks.md)

修改 landing 的代码、UI 包或地图内容的 PR，现在会在 Linux 的 Chromium 里跑一遍 Harness Map，就在原本测试 landing 的那个任务中。

## 细节

- 检查以 1440、1024 和手机宽度打开七个视图，用鼠标、键盘和地址走一遍；有文字被截断、遮挡或被线穿过，都会失败。
- 一项测试用仓库本身核对各个视图：它们提到的地方都存在，重要的地方都画了出来，每个地址都能打开到一个方块上。
- 只改博客文章、文档或其他包时不会触发。
- 手动运行同一组检查：`pnpm --filter @prismshadow/penguin-landing test:e2e:map`。
