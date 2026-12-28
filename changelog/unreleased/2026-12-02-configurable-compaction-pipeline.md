# Session compaction policy, triggers, and CLI dry-run

- **Date:** 2026-12-02
- **Type:** feature
- **Scope:** `amsp`, `core`, `server`, `cli`, `web`, `docs`
- **PR:** [#2029](https://github.com/Prism-Shadow/penguin-harness/pull/2029)
- **Issue:** [#2017](https://github.com/Prism-Shadow/penguin-harness/issues/2017)

[中文版](2026-12-02-configurable-compaction-pipeline.zh.md)

Implemented the two-layer flat compaction policy, fixed four-stage compaction pipeline, custom compaction trigger hooks, HTTP preview and queue endpoints, and CLI management and dry-run commands designed in [#2018](https://github.com/Prism-Shadow/penguin-harness/pull/2018).

## Two-layer policy and strict/lenient validation

- Added flat compaction policy support in `@prismshadow/penguin-core` across `.project_config.toml` (`[compaction]`) and `agent_state/system_config.yaml` (`compaction`) with independent per-field and sub-field precedence (`Agent override > Project default > built-in model-aware defaults`).
- Added automatic model-aware threshold derivation (`max_context_length: "auto"`), `post_turn_ratio`, `max_session_turns`, `max_consecutive_failures`, `prune_tool_outputs`, `retain_tokens`, `summarize_model`, and `restore_state`, while omitting seeded `compaction` blocks from newly created Projects and Agents and advancing `kernel_version` to `2026-12-28` so kernel updates clear untouched legacy seeded blocks.
- Enforced strict validation (`400` / exit `1`) on write paths (`penguin config compaction set`, `PUT /api/projects/:projectId/compaction`, Agent config `PUT`) and non-mutating lenient per-field parsing with warnings on runtime reads, `show`, and `--dry-run`.

## Four-stage pipeline, hooks, and durable Trace rotation

- Implemented the fixed four-stage compaction pipeline in `@prismshadow/penguin-core`: Stage 1 upfront `retain_tokens` fitting plus deterministic `prune_tool_outputs` and `read_file` deduplication (skipping Stage 2 LLM summarization on automatic pressure triggers when post-pruning projected context drops to `<= floor(0.75 * active_trigger)` and below the window ceiling); Stage 2 single-shot `summarize_model` with active-model fallback, warm-prefix model-switch preservation, and isolated head-trim retry; Stage 3 `restore_state` gated by unattended read authorization and `.project_config.toml`, `.vault.toml`, `agent_state`, `.env*`, and `maskPaths` exclusions; and Stage 4 headroom clamping with durable closing-span opening and carried-turn writes before `compaction_end(status: "completed")`.
- Added `compaction` hook commands in `hooks.json`, extended `stop` hooks with `compact` / `compact_focus` and context metrics, added loop guards (`session_turns === 0`), subagent exclusions, and `discard`-mode Task-boundary deferral, and extended `@prismshadow/amsp` with `"compaction"` hooks, `"compact"` decisions, `"hook"` compaction reasons, and optional `provider`, `model_id`, and `isolated` fields on `request_begin`.
- Kept every message nobody has answered across compactions, model switches and restarts: it goes to whatever writes the summary, or is sent again behind the next opening, which names it in the Trace. Its images and audio go with it, as they now do after a stopped or failed request too; a model switch carries the text only. An opening carries only the current working state, and says that a summary was skipped only when it was.
- Left the thinking out of turns that a compaction, a model switch or a restart with other tools puts behind a changed start, for Claude models over Anthropic's Messages API, which refuse it there. Their text and tool calls stay. A restart after a stop, a failed request or a cut-off answer now sends the turn that answered it just as before, so its thinking and the prompt cache hold; until now a Claude model refused the next message, and the conversation went on from a hand-off note. Should such a refusal still come, the request is sent once more without the earlier thinking.
- Estimates no longer end a run: an input that looks too large compacts the context first and is then sent, and the provider decides whether it fits. The context counts as the provider's last total, without the characters of thinking signatures. With `max_context_length: -1` no size compacts the context by itself; `max_session_turns`, hooks and `/compact` still do.
- Changed `stop` hooks to run in the Sessions a person or the server runs only: a subagent's Session, which ran them before, no longer does.
- Added `summarize_model_failure` to `compaction_end`: the chat's compaction row and the CLI name a `summarize_model` that wrote no summary, and why.
- Updated `TraceService` to suppress duplicate carried pre-open turns across multi-shard views when their source records exist in an earlier shard while preserving standalone single-shard replay.

## Server API, CLI, Web, and documentation

- Added `GET / PUT / DELETE /api/projects/:projectId/compaction` (pure read-only `GET` with zero write-back and zero `api_key` exposure), `whenBusy: "reject" | "queue"` on `POST /api/sessions/:sessionId/compact`, and `POST /api/sessions/:sessionId/compact/preview` for zero-LLM, zero-write dry-runs with sandbox-gated `compaction` hook execution.
- Added `penguin config compaction show | set | reset` (routing through the server API when connected and never inferring `--agent-id` from `PENGUIN_AGENT_ID`) and `penguin session compact [session_id] [--focus <text>] [--dry-run]`, plus `/compact [focus]` support in CLI chat and Web. A change of the Project's policy names each Agent that keeps its own value, and the command that clears it.
- Updated Web context threshold calculations for `"auto"` thresholds and refreshed bilingual documentation in `packages/docs/content/`.
