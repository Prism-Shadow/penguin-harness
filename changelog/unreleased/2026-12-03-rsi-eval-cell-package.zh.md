# 将隔离 eval cell 抽成共享包

- **Date:** 2026-12-03
- **Type:** refactor
- **Scope:** `rsi-eval-cell`, `rsi-adapter`, `rsi-server`

[English](2026-12-03-rsi-eval-cell-package.md)

把隔离 Codex 评测 cell、process-tree helper 与 `sha256Prefixed` 摘要 helper 抽到 `@prismshadow/rsi-eval-cell`。adapter 从原有模块重新导出这些符号，L3 server 依赖该共享包以接入 platform mirror runner。cell 的行为测试随代码迁入共享包；adapter 保留再导出冒烟测试与 eval 镜像配置测试。adapter 构建产物此后与普通 workspace 依赖一样在运行时解析共享包的 `dist`，由仓库构建与 CI 依赖链先行构建。运行时行为不变。
