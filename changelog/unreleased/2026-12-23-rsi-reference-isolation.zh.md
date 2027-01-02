# RSI 简单 API：每个公共边界的引用隔离

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `rsi`
- **PR:** [#2327](https://github.com/Prism-Shadow/penguin-harness/pull/2327)
- **Issue:** Community [#95](https://github.com/Prism-Shadow/penguin-harness-community/issues/95)

[English](2026-12-23-rsi-reference-isolation.md)

修复了评审在 TypeScript 与 Python 两套 SDK 中发现的六处引用别名缺口，每处都先有一个复现原始行为的回归测试。`evaluate` 现在在入口一次性捕获候选的版本与文件，之后每个格子都针对该快照运行，因此首轮开始后修改调用方的候选不再混合计分或错误晋升挑战者——串行与并发均已验证。候选树在每个公共边界返回深拷贝（`get`、`current`、`commit`、`lineage`、`best`、`evaluationOf`/`evaluation_of`、`toJSON`/`to_json`、`fromJSON`/`from_json`），含嵌套的文件、分数、指标与 token，并在挂载与恢复时存入深拷贝；修改返回值、导出内容或恢复来源不再触及内部状态，回滚仍匹配原始文件与得分。`sample` 为每个提案把每条历史投影成各自的版本与深拷贝指标，因此两个各自修改历史的提案不会改动基准、同级提案与评测 ID，`failed_runs` 诊断也绝不传入变异端口；Reflexion 循环交给反思端口一份深拷贝评测，它可就地修改或抛错而触及不到循环的记录或候选树。`update` 在晋升前构造并序列化 `VerificationProof`，因此无法规范化的运行时（TypeScript 的 `undefined` 字段、Python 的非有限字段）会抛错而不移动 `current`、`effective`、评测或回滚状态，批准仍可重试。TypeScript 经验库现在仅按 `text`、`agent_state_version` 与 `benchmark_id` 计算身份并存储教训，与 Python 对齐：重复追加完整条目会去重，带旧 ID 改文本会单独入库，导出/恢复也正确去重。两套 SDK 把整数值的 `runs_per_case`（如 `2.0`）规范化为 `2`，使评测 ID 与门禁判定与整数写法一致，同时布尔、非整数与非有限值仍被拒绝。新增一个针对浮点写法的共享一致性向量，以及每套 SDK 十个隔离回归测试；公共接口、历史有效数据与正常晋升/回滚语义保持不变。