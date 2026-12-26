# RSI 简单 API：`sample`/`evaluate`/`update` 原语与 TS/Python 双 SDK

- **Date:** 2026-12-21
- **Type:** feature
- **Scope:** `rsi`, `server`
- **PR:** [#2326](https://github.com/Prism-Shadow/penguin-harness/pull/2326), [#2327](https://github.com/Prism-Shadow/penguin-harness/pull/2327)
- **Issue:** Community [#95](https://github.com/Prism-Shadow/penguin-harness-community/issues/95)

[English](2026-12-21-rsi-simple-apis.md)

新增零依赖包 `@prismshadow/rsi`，让宿主能在进程内跑起递归自我改进循环——模型保持不变，被进化的是 harness。`sample` 通过宿主的变异端口提出候选文件集，并作为新版本提交进带版本的候选树；`evaluate` 通过宿主的运行与评估端口跑满"用例×次数"矩阵，返回聚合指标、每用例波动和规范评测 ID，只要缺一格就返回带失败码的空记录；`update` 在 `score_strict` 或 `pareto` 策略下把挑战者与基线比较：每条记录必须携带它所评测的那个候选快照的哈希、不含失败的运行，且单次运行的分数都必须是 0–100 内的有限值、每用例证据与它们一致；评分与单次运行分数都必须是有限数值，绝不接受布尔值；每个提案都拿到经验库教训各自的一份副本、每次运行都拿到该快照各自的一份副本，就地修改改不动它们；批准则把树向前滚动并密封一份可验证的 `VerificationProof`，拒绝则把挑战者的版本标记为拒绝——唯独根版本永不被拒绝，即使它已不再是当前版本，它是每次撤退依赖的兜底。评分标准只存在于评估端口：基准用例只带 id 和提示词，变异与运行的输入永远不含自己被按什么打分。版本号永不复用——拒绝、回滚、从持久化恢复之后都不会——候选树与一个只追加、按内容去重的经验库以纯 JSON 持久化。提案在有序并发池里运行（默认并发 4，上限 8），版本按提案顺序分配，所以一个种子只指向一条轨迹。

两个参考算法由原语组合而成：OPRO 式的分数历史搜索与 Reflexion 式的教训循环。空评测绝不会被反思：它的原始评分器诊断留在记录里供宿主读取，到不了反思端口、经验库或下一轮提案，而完整评测仍照常把教训入库。两套 SDK 都附带一个可运行的 Trace 映射示例和回归测试，把每个评测格子——一个（用例，运行）坐标——解析回它对应的宿主 Session 与 Trace，覆盖完整矩阵、已开 Session 才失败的运行，以及互不串号的并发或重复评测；Trace 不会被抄进记录，服务器端到端测试也以同样方式解析真实 Session 的 Trace。`packages/rsi/python` 下的纯标准库 Python SDK 实现同一套线上词汇——RFC 8785 规范 JSON、PRFC-0028 的域分离哈希公式、逐位一致的带种子 mulberry32——两个 SDK 复现同一组冻结一致性向量，含一次完整的搜索轨迹。server 包新增端到端测试，把端口接到真实 Session 与回环 mock 模型上：一轮 Reflexion 让一个写报告的 Agent 通过自己的 AGENTS.md 从 0 分升到 100 分，门禁密封的证明可验证，被拒候选的版本号不再重发。设计 RFC 为 PRFC-0049，单独成 PR。