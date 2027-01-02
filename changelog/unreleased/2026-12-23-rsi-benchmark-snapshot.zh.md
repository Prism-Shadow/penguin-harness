# RSI 简单 API：`evaluate` 在入口快照基准

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `rsi`
- **PR:** [#2327](https://github.com/Prism-Shadow/penguin-harness/pull/2327)
- **Issue:** Community [#95](https://github.com/Prism-Shadow/penguin-harness-community/issues/95)

[English](2026-12-23-rsi-benchmark-snapshot.md)

修复了评审在 TypeScript 与 Python 两套 SDK 中发现的一处基准引用别名缺口。`evaluate` 虽在入口密封了基准摘要，却仍持续读取调用方的活用例对象，因此运行中途修改调用方提示词的 rollout 能让后续运行按已改提示词计分、却沿用已密封的摘要：在 v1 与 v2 文件相同、单用例提示词为 `"0"`、两次运行且并发 1 时，首个 v2 rollout 之后把提示词改为 `"100"`，会使 v2 得 `[0, 100]`、v1 得 `[0, 0]`，二者记录的摘要相同，门禁于是晋升了那个并未改变的候选。`evaluate` 现在在任何异步让出、回调或摘要计算之前，于入口一次性复制基准 id 与每个用例的有序副本（id、prompt 及摘要会哈希的其他任何字段），摘要、校验、调度、rollout、judge、聚合、记录生成与异常路径统一读取这份快照而非调用方对象；rollout 与 judge 端口仍只拿到全新的 `{id, prompt}` 投影。公共 API、有效记录格式、评测 ID 与失败语义保持不变，快照密封的摘要与未修改对照一致。每套 SDK 新增五个回归测试，覆盖原始场景的串行与并发（两版本都保持 `[0, 0]`、摘要与用例身份同对照一致、`update` 拒绝且 v1 仍生效）、多用例下中途修改基准 id、用例 id、提示词以及增删重排用例，以及真正更优的候选仍能晋升。此前已修复的候选、history、proof、经验库与 runs 规范化边界不受影响。