# Optional lossless in-session model switching

- **Date:** 2026-12-02
- **Type:** feature
- **Scope:** `core`, `amsp`, `server`, `cli`, `web`
- **PR:** [#2033](https://github.com/Prism-Shadow/penguin-harness/pull/2033), [#1983](https://github.com/Prism-Shadow/penguin-harness/pull/1983)
- **Issue:** [#1962](https://github.com/Prism-Shadow/penguin-harness/issues/1962)

[中文版](2026-12-02-lossless-model-switch.zh.md)

Added lossless in-session model switching (`mode: "preserve" | "compact" | "auto"`, defaulting to `"auto"`) so switching models mid-session keeps full uncompacted conversation history inside the active Trace shard whenever the active context fits within the target model's switch budget.

## Details

- Added `mode` (`"auto"`, `"preserve"`, `"compact"`) to `Session.switchModel`, `POST /api/sessions/:id/switch-model`, and CLI `/switch-model` (`--preserve` / `--compact`). Under `"auto"`, switches preserve history in place when estimated context tokens sit strictly below the target model's switch budget and compact into a rotated shard otherwise; explicit `"preserve"` returns `409` (`context_exceeds_target` or `unsupported_preserve`) before emitting records or mutating the active Session when lossless transfer cannot proceed.
- Added vendor-independent cross-provider wire projection in `core`: native turns retain provider `fidelity` and signed reasoning blocks across round-trip switches (`A -> B -> A`), foreign turns strip provider-bound `fidelity` and encrypted or opaque reasoning while synthesizing `"[reasoning omitted]"` for reasoning-only assistant turns, `tool_call_id` values map injectively across committed history and pending carry-over, and historical or carry-over images fold to text placeholders in memory when targeting a non-vision model.
- Updated `# Environment` `Provider` and `Model ID` lines on the active model's system prompt during lossless switches while preserving the frozen session snapshot so switching back to an earlier model restores its byte-identical system prompt prefix.
- Updated `resumeTrace`, `forkSessionTrace`, `contextIsClosed`, and per-request Trace cost attribution to replay mid-shard `session_update` records deterministically and price each `token_usage` record against the model active at that request span; added `"unavailable"` to `ErrorCode` for Trace-handoff compaction pairs when the outgoing model cannot run summarization.
- Updated the Web App model picker to switch immediately with `mode: "preserve"` when context fits the target budget, offer a secondary **Compact and switch** action on candidate rows when uncompacted turns exist, and open a confirmation dialog for `mode: "compact"` if the server refuses with `409 context_exceeds_target` or `unsupported_preserve`.
