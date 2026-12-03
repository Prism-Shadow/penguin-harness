# 在 L3 主机上运行 platform_mirror 评测

- **Date:** 2026-12-03
- **Type:** feature
- **Scope:** `rsi-server`, `rsi-eval-cell`

[English](2026-12-03-rsi-platform-mirror-runner.md)

参考实验驱动不再拒绝 `eval_environment: "platform_mirror"`，而是通过共享隔离 eval cell 执行。每个 case run 在 L3 主机的 Docker cell 内运行，抽取出的最终输出交给配置的模型评分。baseline 在来源支持 pull 时仍拉取当前 Skill；仅 push 的来源在无 baseline Skill 的情况下评测。`RSI_EXPERIMENT_EVAL_IMAGE` 选择 cell 镜像，`RSI_EXPERIMENT_CODEX_HOME`（回退到 `CODEX_HOME`）提供复制进每个 cell 的 `auth.json`。

## 失败关闭的可用性

除非 Docker、配置的 eval 镜像与 Codex `auth.json` 同时存在，`platform_mirror` 返回 `unsupported_capability`。进程被杀死后遗留的 cell（含凭据副本）在启动时清扫。`target_harness` 继续走来源 adapter，行为未变。
