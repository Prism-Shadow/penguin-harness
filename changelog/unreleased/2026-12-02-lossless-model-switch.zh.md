# 可选的会话内无损模型切换

- **Date:** 2026-12-02
- **Type:** feature
- **Scope:** `core`, `amsp`, `server`, `cli`, `web`
- **PR:** [#2033](https://github.com/Prism-Shadow/penguin-harness/pull/2033), [#1983](https://github.com/Prism-Shadow/penguin-harness/pull/1983)
- **Issue:** [#1962](https://github.com/Prism-Shadow/penguin-harness/issues/1962)

[English](2026-12-02-lossless-model-switch.md)

新增会话内无损模型切换（`mode: "preserve" | "compact" | "auto"`，默认 `"auto"`）：当当前上下文落在目标模型的切换预算之内时，中途切换模型直接在当前活跃 Trace 分片内保留全部未压缩对话历史，无需压缩摘要或切分新分片。

## 细节

- 为 `Session.switchModel`、`POST /api/sessions/:id/switch-model` 与 CLI `/switch-model`（`--preserve` / `--compact`）新增 `mode`（`"auto"`、`"preserve"`、`"compact"`）。`"auto"` 在预估上下文 Token 严格低于目标模型切换预算时原位保留历史，超出时自动压缩并轮转新分片；显式 `"preserve"` 在无法无损切换时于写出任何记录或改动当前 Session 之前直接返回 `409`（`context_exceeds_target` 或 `unsupported_preserve`）。
- 在 `core` 中新增与厂商无关的跨提供商线协议投影：同源轮次在往返切换（`A -> B -> A`）后原样保留提供商 `fidelity` 与签名推理块；异源轮次剥离绑定特定提供商的 `fidelity` 及加密或不透明推理内容，并为仅含推理的助手轮次合成 `"[reasoning omitted]"` 占位文本；`tool_call_id` 在已提交历史与待注入 carry-over 间做无碰撞单射归一化；切往不支持视觉的模型时在内存中将历史与 carry-over 图片折叠为文本占位说明而不改动磁盘 Trace。
- 无损切换时仅更新当前模型系统提示词 `# Environment` 段落中的 `Provider` 与 `Model ID` 行，其余冻结快照保持不变，使切回原模型时逐字节恢复原先的系统提示词前缀。
- 更新 `resumeTrace`、`forkSessionTrace`、`contextIsClosed` 与按请求粒度的 Trace 费用归因，确定性地重放分片中途的 `session_update` 记录，并按各次 `token_usage` 所在请求区间实际生效的模型计价；在 `ErrorCode` 中新增 `"unavailable"`，用于原模型不可达而走 Trace 路径移交时的闭合压缩记录对。
- 更新 Web 端模型选择器：上下文未超目标预算时直接发送 `mode: "preserve"` 立即切换，存在未压缩轮次时在候选模型行上额外提供「压缩并切换」次要操作，若服务端以 `409 context_exceeds_target` 或 `unsupported_preserve` 拒绝则弹出确认框供用户改走 `mode: "compact"`。
