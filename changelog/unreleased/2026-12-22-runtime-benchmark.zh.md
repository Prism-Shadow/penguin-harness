# Agent 运行时基准测试

- **Date:** 2026-12-22
- **Type:** process
- **Scope:** `core`, `tooling`, `skills`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[English](2026-12-22-runtime-benchmark.md)

新增一套基准测试，衡量 Harness 自身的开销：用脚本化的供应商代替模型，测量时间、CPU 与内存，不需要网络和密钥。它用于对比两份检出。

## 细节

- `packages/core/bench/run.mjs` 在给定检出的构建产物上运行各个场景：新 Session 与恢复的 Session 的首个请求、500 轮、文本与工具参数的长流、一轮内 1、8、32 个工具调用、等待中的审批、前台与后台的 Subagent、输出 200 MB 的命令、五个阶段的停止，以及经过服务端的同一条路径。
- 每一轮内各检出交替运行；只有逐轮差值的 99% 区间不含零时，才报告差异。
- `packages/core/bench/same-requests.mjs` 在两份检出上运行同一个脚本化 Task，走遍全部内置工具，并逐字节比较发往供应商的请求。
- `packages/core/test/runtime-footprint.test.ts` 在十二轮的 Session 与四个 Subagent 上清点供应商连接、进程、停止信号的监听器与 Trace 记录。
- 开发 Skill 的验证参考文档介绍了这两条命令。
