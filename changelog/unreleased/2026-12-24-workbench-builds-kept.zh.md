# 启动后打开应用，不再重新编译

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `library/workbench`
- **PR:** [#2515](https://github.com/Prism-Shadow/penguin-harness/pull/2515), [#2453](https://github.com/Prism-Shadow/penguin-harness/pull/2453), [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519)

[English](2026-12-24-workbench-builds-kept.md)

以前每次启动 PenguinHarness 后，第一次打开某个 Agent 时，服务器会把它的所有应用重新编译一遍，期间其他请求都得不到响应。现在只要应用和 PenguinHarness 都没有变化，就直接加载上次编译好的结果。

## 细节

- 编译结果仍放在应用自己的文件夹里，旁边多了一个标记文件，内容是这些文件连同编译依据的哈希值：源码、PenguinHarness 的版本，以及检查时所用的接口和页面组件。只要有一项不同，或者服务器在应用加载完成前就退出了，就照旧重新编译和检查。
- 加载失败的应用，以及使用了自己文件夹里所装软件包、链接文件或文件夹以外文件的应用，仍然每次启动都编译。手动重新加载的应用也一样。
