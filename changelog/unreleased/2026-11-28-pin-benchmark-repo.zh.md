# 固定内置 Benchmark 仓库版本并以白名单发布

- **Date:** 2026-11-28
- **Type:** process
- **Scope:** `scripts`
- **PR:** [#1944](https://github.com/Prism-Shadow/penguin-harness/pull/1944)

[English](2026-11-28-pin-benchmark-repo.md)

构建按 `scripts/benchmarks.lock.json` 中的提交拉取 `penguin-harness-benchmark`，不再跟随 `main` 头；
缓存以该提交与 include 列表为键。内置 Benchmark 即该文件的白名单：PenguinHarness Sec A 至 E 与
GDPEVO Essential 各包。仓库中的其他包不再打包，`catalog.json` 与之一致。include 的任一模式未匹配到
包时构建失败。`pnpm bump:benchmarks` 用于更新固定版本。
