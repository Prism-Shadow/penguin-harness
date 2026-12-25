# 启动后打开应用，不再重新编译

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `library/workbench`, `library/http`
- **PR:** [#2515](https://github.com/Prism-Shadow/penguin-harness/pull/2515), [#2453](https://github.com/Prism-Shadow/penguin-harness/pull/2453)

[English](2026-12-24-workbench-builds-kept.md)

以前每次启动 PenguinHarness 后，第一次打开某个 Agent 时，服务器会把它的所有应用重新编译一遍，期间其他请求都得不到响应。现在只要应用和 PenguinHarness 都没有变化，就直接加载上次编译好的结果。

## 细节

- 编译结果仍放在应用自己的文件夹里。它由什么编译而来，记录在 Agent 目录下的 `workbench-builds/` 中：源码、编译器、PenguinHarness 的版本、检查时所用的接口和页面组件，以及每个编译文件的哈希值。只要其中一项不同，或者编译文件被改动、损坏，就照旧重新编译和检查。
- 沙箱中的 Agent 无法写入 `workbench-builds/`，因此不能把改过的文件冒充为检查过的文件；除非它的工作区包含 PenguinHarness 的数据文件夹。
- 加载失败的应用，以及使用了自己文件夹里所装软件包的应用，仍然每次启动都编译。手动重新加载的应用也一样。
- 编译器读到的，正是确定应用版本时的那份文件，因此编译期间的修改不会混进旧版本。
