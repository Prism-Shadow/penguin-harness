# 自进化工作台从一个归档把 Benchmark 种子写进数据目录

- **Date:** 2026-11-29
- **Type:** fix
- **Scope:** `server`, `cli`, `desktop`, `landing`, `ui-gallery`, `docs`
- **PR:** [#1974](https://github.com/Prism-Shadow/penguin-harness/pull/1974)

[English](2026-11-29-rsi-workbench-0-2-1.md)

内置插件 `@penguinharness/rsi-workbench` 升到
[0.2.1](https://github.com/Prism-Shadow/penguin-harness-rsi-platform/releases/tag/v0.2.1)
（[PRFC-0036](https://github.com/Prism-Shadow/penguin-harness-design/pull/635)）。每个新建 Project
都会把工作台目录复制进默认 Agent 的 Agent State、提交并编译，它从 499 个文件减到 44 个。

## 细节

- 种子以一个文本归档随工作台目录分发（`seeds.json.gz.b64`，47 KB），加载时写进工作台的数据目录，每个路径按 zip 导入的规则检查；不再经过 Agent State 及其 git 历史。
- `.seeded` 标记记下种子集合的版本与写过的 id。插件的新版本只写数据目录从未有过的种子，不覆盖已有的 Benchmark，删掉的种子不再回来。已有种子出了新版本时，它的卡片上出现更新图标；应用后经覆盖导入替换这个 Benchmark 及其评估记录，正在评估的 Benchmark 仍会被拒绝。
- 内置 Benchmark 只有 PenguinHarness Benchmark Sec A–E 与 GDPEVO Essential 的六组 Train/Test，另带示例。不再附带 `penguinharness-benchmark-biomedical-repeated-measures`：新 Project 不再得到它，Agent 已有的副本保留。官网的评测集类别随之去掉「生物医学」。
- TOML 与 YAML 解析器改为处理器运行时加载的打包 `.js`，服务端每次加载不再类型检查与输出 88 个内嵌的 TypeScript 文件。工作台目录不含桌面端打包会剥掉的 `*.d.ts`。
- 处理器不经由数据目录里的链接读写（`.seeding/`、`.seeded`、清单、记分、导出的文件）。
- 组件画廊与官网改从包的 `seeds/` 读取种子，不再读工作台目录。
- 桌面端打包后的检查（`packages/desktop/scripts/verify-packed-cli.mjs`）另核对每个内置插件的工作台目录完整到达：electron-builder 打包插件时会剥掉部分文件（一切 `*.d.ts`）。
- 旧的种子标记读到 1.0，见[向后兼容](2026-11-29-backward-compatibility.zh.md)。
