# PRFC-0028 RSI API

[中文版](PRFC-0028-rsi-api.zh.md)

- Feature Name: `rsi-api`
- Start Date: 2026-11-27
- Category: PRFC-0019

## Summary
[summary]: #summary

RSI API (Recursive Self-Improvement API, standalone HTTP protocol under `/v1`) defines a cross-harness self-improvement protocol that connects coding agents (Codex CLI, Claude Code, OpenCode, PenguinHarness, and custom HTTP adapters) to a standalone RSI platform process. The RSI platform runs independently from Penguin's server process and main database, and PenguinHarness itself connects symmetrically as an external L2 adapter. Instead of letting an agent mutate its own Skills blindly, the protocol enforces a four-stage, six-step closed loop: capture real interactions into a dedicated `rsi_*` store via dual-path `SessionSnapshot` ingestion (`traces.pull` + `traces.push`) built on AMSP records ([PRFC-0018](./PRFC-0018-amsp.md#amsp)); freeze and pin snapshots into a reproducible Benchmark; iterate candidate Skill bundle `v1` against baseline `v0` in an isolated environment; and allow atomic directory writeback (`skills.push`, plus `skills.rollback`) only when a cryptographic `VerificationProof` clears an eight-step deterministic gate. Across heterogeneous harnesses, the protocol treats incomplete visibility as a first-class contract via five-domain four-state visibility, explicit `gaps`, separate `SyncState` and `DeliveryStatus`, and three-tier `SkillEvidence`.

## Motivation
[motivation]: #motivation

### Self-editing a Skill is easy; proving it improved is hard

Modern agents depend heavily on harness-layer configuration: Skills, hooks, instructions, and tool definitions. Having a model edit a `SKILL.md` file is trivial, yet doing so safely in production hits two engineering walls:

1. **No objective comparison against a baseline.** Reviewing a single conversation creates overfitting: an edit can fix one edge case while silently regressing common workflows. Without a frozen Benchmark comparing baseline `v0` and candidate `v1` under identical model, thinking, and run settings, quality claims are anecdotal.
2. **External harnesses yield incomplete telemetry.** Logs may be truncated, enterprise policies may hide tool calls or subagents, transient hooks may fail to capture events, and some harnesses do not support replaying history. When a pipeline treats "not observed" as "never happened" (`0` or `[]`), both Benchmark sampling and Skill attribution become distorted.

### One thin adapter boundary across harnesses

PenguinHarness already defines AMSP ([PRFC-0018](./PRFC-0018-amsp.md#amsp)) as its session stream format and RSI Toolkits ([PRFC-0019](./PRFC-0019-rsi-toolkits.md#evaluation-contract)) as its optimization algorithms and evaluation contract. What is missing is a uniform, non-blocking boundary that lets external harnesses feed real runs into that loop and receive verified Skill updates back, without turning PenguinHarness into a brittle scraper or letting unverified writes touch a developer's live Skill directory.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Three-layer architecture and the 6-step closed loop

The system separates responsibilities across three layers:

1. **L1 Coding Harness** — runs normally (Codex CLI, Claude Code, OpenCode, PenguinHarness, or custom agents). Optional observation hooks emit empty `stdout` and exit `0` so they never block turns or alter agent behavior.
2. **L2 Thin Adapter (standalone source process)** — runs on the source machine alongside the harness (default loopback bind `127.0.0.1:7374` when bidirectional). It exposes the 10 adapter methods under `/v1/*`, normalizes native logs or RPC streams into `SessionSnapshot` payloads, maintains a persistent local queue, assigns monotonic `revision` numbers per `(source_id, session_id)`, owns host-side Skill writeback state (`skill_epochs`, `skill_push_receipts`, `skill_backups`), and runs deterministic validation before writing Skills. PenguinHarness connects through a symmetric L2 adapter rather than embedding RSI routes inside its main server.
3. **L3 RSI Platform (standalone platform process)** — runs as an independent process decoupled from Penguin's main server and `web.db` (default loopback bind `127.0.0.1:7373`). It exposes `POST /v1/traces/push` and standalone platform admin endpoints under `/admin/v1/*`, owns its dedicated SQLite database (`rsi.db`, holding `rsi_sources`, `rsi_tokens`, `rsi_sessions`, `rsi_revisions`, and `rsi_revision_pins`) plus a content-addressed blob store, pins snapshots referenced by Benchmarks, iterates `v1` offline against `v0`, issues `VerificationProof`, and exposes data to the workbench over localhost HTTP.

Four lifecycle stages execute clockwise across steps 1 through 6:

| Stage | Protocol steps (1–6) | Core problem solved | Key output | Workbench surface |
|---|---|---|---|---|
| **1. Local capture** | 1. `harness.info` discovery<br>2. `traces.list` + `traces.pull` history read<br>3. `hooks.*` + `traces.push` live push | Capture real runs non-blockingly with durable offline buffering and explicit gap tracking | Isolated `rsi_*` rows, `visibility`, `gaps` | Platform pre-stage (connect & capture) |
| **2. Benchmark freeze** | 4. Clean, cluster, and pin `(source_id, session_id, revision, content_sha256)` | Lock the evaluation ruler so external edits or log pruning never mutate historical baselines | Benchmark package + pinned snapshot revision | Author & Evaluate tabs |
| **3. Offline optimization** | 5. `skills.pull` pins `v0`; iterate `v1` in an isolated runner against the Benchmark | Isolate experiments from the developer's live Skill directory | Candidate `SkillBundle` `v1` + metrics | Optimize tab |
| **4. Verified writeback** | 6. Issue `VerificationProof`; `skills.push` checks proof + `base_hashes`, backs up, and atomically replaces; `skills.rollback` on fault | Enforce quantitative gate before writing, block concurrent external edits, and support one-step rollback | `VerificationProof` + `backup_id` + `trust_state` | Optimize tab (rollout & rollback) |

**Unified dual paths (`pull` + `push`).** Both `traces.pull` (platform-initiated read by ID) and `traces.push` (adapter-initiated incremental push) share the exact same reader, `AmspRecord` normalization, and `revision` rules. On the adapter side, `traces.pull` is strictly read-only; when the platform imports pulled snapshots, it hands them to the RSI receiver's internal import path, reusing `traces.push` merge and transaction rules so two divergent histories can never form.

**Single Trace vs. Benchmark.** A single Trace explains task context, Skill evidence, and one execution path. It never proves optimization quality on its own; improvement must be demonstrated by comparing `v0` against `v1` on the same pinned Benchmark.

### Access tiers: white box, gray box, and black box

External harnesses vary in what they expose. `access_level` summarizes the tier, while `connection_modes` combined with per-item `capabilities` determines which endpoints are actually callable:

| Tier | Readable telemetry | Writable assets | Protocol profile | Workbench & evaluation boundary |
|---|---|---|---|---|
| **White box** (`white_box`) | Full messages, tool calls, Skill evidence, subagents, raw logs | Skills, hooks, rollback | All methods supported (`eval.run` optional); core domains typically `available` | Full session tree, tool timeline, Skill evidence badges, automated writeback |
| **Gray box** (`gray_box`) | Partial messages/tools/Skill evidence; subagents may be omitted | Partial Skills or manual approval | `harness.info` + `traces.*` required; `hooks.*` / `skills.*` gated by `capabilities` | Surfaces coverage on `partial` domains; writeback still requires `VerificationProof` |
| **Black box** (`black_box`) | Inputs/outputs or external scores only | Typically read-only | Minimal `harness.info` + `traces.*` (or external scoreboard entry); hook/skill writes return `501` | Hides hook & writeback actions; scores I/O only and never claims Skill attribution |

### Three orthogonal state models

To avoid conflating "not yet delivered", "not permitted", and "checked and absent", the protocol separates three dimensions:

1. **Five-domain, four-state visibility (`visibility` + `gaps`).** Every `SessionSnapshot` reports `visibility` across five domains: `messages`, `tool_calls`, `skill_usage`, `subagents`, and `raw_log`. Each domain takes one of four states:
   - `available`: confirmed complete within readable scope; only here does `[]` mean "checked and none used".
   - `partial`: partially captured; must include at least one `Gap` (`{returned, total_known?}` or `{lost_from, lost_to}`).
   - `unavailable`: source does not provide it or denied access; omit corresponding fields and attach a `Gap` (`unsupported`, `policy`, or `denied`).
   - `unknown`: adapter cannot determine presence; omit corresponding fields and attach a `Gap` (`unreported` or `source_error`). Missing the entire `visibility` object fails with `400`; missing an individual domain key defaults fail-closed to `unknown`.
2. **Delivery separation (`SyncState` vs. `DeliveryStatus`).** `SyncState` (`synced` / `pending` / `stale`) is populated solely by the RSI receiver to describe database freshness. `DeliveryStatus` (`source_revision`, `pending_count`, `buffer_bytes`) is populated solely by the adapter to describe its outbound queue. Delivery lag sets `sync.state = "pending"` or `"stale"`, never downgrades `visibility = "available"`, and never fabricates a content `Gap`. Local buffers cap at configured byte/age limits (recommended `2 GB` / `14 days`) and stop capturing with a `not_captured` gap rather than silently dropping oldest events.
3. **Three-tier Skill evidence (`skill_evidence`).** Installing a Skill is not using it:
   - Layer 1 (**Installed**): asset inventory via `skills.pull`; never enters `active_skills`.
   - Layer 2 (**Loaded**): deterministic declarations/observations (`source_metadata`, `prompt_roster`, `use_skills_marker`, `tool_read`) or heuristic (`shell_read`).
   - Layer 3 (**Invoked**): explicit invocation (`explicit_invocation`).
   Only Layer 2 and Layer 3 entries populate `active_skills` (`set(active_skills) == set(skill_evidence.name)`). Heuristic-only `shell_read` limits `skill_usage` to `partial`, where empty evidence must omit `active_skills` rather than emit `[]`.

### Five-tier offline durability guarantees

| Data state | Durability & consistency guarantee | Recovery path | Protocol expression |
|---|---|---|---|
| **1. Persisted in RSI** | Ack returned only after DB commit; `(source_id, session_id, revision)` unique | None; lost acks deduplicate idempotently via `(revision, content_sha256, metadata_sha256)` | `accepted: "stored" \| "duplicate"`, `sync.state = "synced"` |
| **2. Captured, unsent** | Adapter persistent queue survives restarts; non-blocking; kept until ack | Resend at-least-once from `last_acked_revision` or platform `traces.pull` | `hooks.status.delivery`, `sync.state = "pending"`, `409 not_synced_yet` |
| **3. Never exposed** | Permanently recorded as a gap; automatic retries forbidden | Mark `unsupported` / `policy` / `denied` and halt retries | `visibility = "unavailable"` + `Gap`, fields omitted |
| **4. Ephemeral events** | Only flushed portions can be re-sent; uncaptured spans are honestly lost | `source_replay = false` enforces `local_buffer`; report lost range on reconnect | `gaps: [{domain, reason: "not_captured", detail: {lost_from, lost_to}}]` |
| **5. Late stale snapshot** | Ordered strictly by `revision`, immune to clock skew or network reordering | Receiver returns `stored_revision`; sender refreshes and advances `revision` | `accepted: "stale_ignored"` (`409 snapshot_stale` when `strict: true`) |

If the external harness deletes local history, `traces.pull` returns `404 session_not_found`, while RSI preserves previously ingested snapshots marked as captured up to `revision N`.

### Workbench 3-step mapping and 6 recovery actions

Connection setup and ingestion sit as a platform pre-stage, while the workbench (`@penguinharness/rsi-workbench`) structures the workflow into three tabs: **Author + Evaluate** (Stage 2: freeze Benchmarks, score baseline `v0`, enforce coverage warnings and disallow connecting trend lines across mismatched domain coverage) and **Optimize** (Stages 3–4: run offline iterations, inspect Pareto trade-offs and per-case regressions, push `v1`, or roll back).

All `RsiError` responses converge via `code`, `phase`, `retryable`, and redacted `repair_hint` into six deterministic recovery actions: **pull backfill** (`source_unavailable`, `not_synced_yet`), **repush or rebuild** (`revision_gap`), **reauthorize** (`unauthorized`, `permission_denied`), **manual action** (`hook_trust_pending`, `verification_gate_failed`, `revision_pinned`, `rollback_failed`), **accept degradation** (`unsupported_capability`, `hook_write_denied`, `target_write_denied`), and **manual merge** (`revision_conflict`, `skill_conflict_detected`, `request_id_conflict`).

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Standard methods, routes, and auth conventions

Protocol `v1` defines 11 `<domain>.<action>` methods (9 core + 2 optional extensions) under the standalone `/v1` prefix using `snake_case` JSON payloads and UTC ISO 8601 timestamps. L2 and L3 run as separate processes with distinct base URLs: ten methods are served on the **L2 Adapter endpoint** (`<adapter_base_url>/v1/...`), while `traces.push` is served on the **L3 RSI Receiver endpoint** (`<rsi_server_base_url>/v1/traces/push`). Standalone L3 platform management (source registration, token issuance/rotation, stored-session queries, in-process `sessions/import`, and Benchmark revision pins) lives under `<rsi_server_base_url>/admin/v1/...`, separate from Penguin's HTTP API.

| Category | Method | Provider (host) | HTTP route (`/v1`) | Idempotency | Required credential | Responsibility |
|---|---|---|---|---|---|---|
| Discovery | `harness.info` | L2 Adapter | `GET /v1/info` | Idempotent | `control:read` | Return `source_id`, `harness_type`, modes, `access_level`, `capabilities`, `default_visibility` |
| Hooks | `hooks.install` | L2 Adapter | `POST /v1/hooks` | By `hook_id` | `control` + `hooks:manage` | Back up host config and install non-blocking observation hook |
| Hooks | `hooks.status` | L2 Adapter | `GET /v1/hooks/status` | Idempotent | `control` + `hooks:read` | Return four-state `status`, native `trust_status`, `DeliveryStatus`, `action_required` |
| Hooks | `hooks.uninstall` | L2 Adapter | `DELETE /v1/hooks/:hook_id` | Idempotent | `control` + `hooks:manage` | Remove `hook_id` and restore config; keep buffer unless `purge_buffer: true` |
| Traces | `traces.list` | L2 Adapter | `POST /v1/traces/list` | Idempotent | `control:read` | Page-based discovery ordered by `(source_updated_at DESC, source_id ASC, session_id ASC)` |
| Traces | `traces.pull` | L2 Adapter | `POST /v1/traces/pull` | Idempotent | `control:read` | Pure read returning full `SessionSnapshot` by `{session_id}` |
| Traces | `traces.push` | **L3 RSI receiver** | `POST /v1/traces/push` | `revision` + dual hashes | `ingest` token (`source_id` bound) | Ingest `delta` or `snapshot`, committing DB transaction before ack |
| Skills | `skills.pull` | L2 Adapter | `POST /v1/skills/pull` | Idempotent | `control:read` | Pull complete `SkillBundle[]` directories to pin baseline `v0` |
| Skills | `skills.push` | L2 Adapter | `POST /v1/skills/push` | By `request_id` | `control` + `skills:write` | Verify `VerificationProof` + `base_hashes`, back up, and atomically replace |
| Extension | `skills.rollback` | L2 Adapter | `POST /v1/skills/rollback` | By `backup_id` | `control` + `skills:write` | Check `expected_current_hashes` and atomically restore backup |
| Extension | `eval.run` | L2 Adapter | `POST /v1/eval/run` | Non-idempotent | `control` + `eval:run` | Run one isolated case on target harness; return `session_id` for `traces.pull` |

**Authentication and guards.** All protocol and L3 admin calls accept `Bearer` tokens and JSON only (no cookies, no wildcard CORS). Protocol credentials separate connection-scoped `ingest` tokens (bound to `source_id`, `traces:push` only) from `control` tokens (`control:read`, `hooks:*`, `skills:write`, `eval:run`), while L3 `/admin/v1/*` uses a dedicated local admin Bearer token stored with owner-only permissions. Missing scopes return `403 permission_denied`; disabled capabilities return `501 unsupported_capability` before any write; `protocol_version !== "v1"` returns `400 protocol_version_unsupported`. Listing already-ingested sessions in the workbench queries L3's `/admin/v1` store directly rather than calling an adapter's `traces.list`.

### Capability discovery and hook lifecycle (`HarnessInfo` and `HookStatus`)

`HarnessInfo` is the single source of truth for connection capabilities:

- Required fields: `protocol_version: "v1"`, `source_id` (restart-stable host + harness home + profile ID, never `cwd`), `harness_type` (`"codex" | "claude_code" | "opencode" | "penguin" | "custom"`), `connection_modes` (`Array<"push" | "pull">`), `access_level` (`"white_box" | "gray_box" | "black_box"`), `capabilities` (`traces.{list,pull,push,source_replay}`, `skills.{pull,push,rollback,needs_manual_approval,scopes,writable}`, `hooks.{install,events}`, `eval.run`), and `default_visibility`. Optional: `harness_version`.
- Connections carry opaque `project_id` (and optional `agent_id`) labels on L3 rather than database foreign keys into Penguin's `web.db`; the protocol omits per-request `supported_scopes`. Outbound-only (`["push"]`) adapters attach a `connection` summary on initial `traces.push`.
- If `traces.source_replay === false`, `hooks.install` rejects `delivery.mode: "native_log"` with `400 invalid_request` and requires `"local_buffer"`.

`HookStatus` strictly separates RSI protocol runtime state from native host trust:

- `status`: `"not_installed" | "pending_trust" | "active" | "broken"` (never collapsed to a boolean).
- `trust_status`: `"managed" | "trusted" | "untrusted" | "modified" | "unknown"`. Whenever native trust is `untrusted` or `modified`, or `current_hash !== trusted_hash`, `status` transitions to `pending_trust` and sets `action_required` (e.g. `"trust_hook"`).
- `hooks.install` backs up every modified host config (`config_backup_paths`) and supports `dry_run: true`. `hooks.uninstall` restores configs and preserves buffered events unless `purge_buffer: true` is explicitly passed.

### Versioned snapshots, normalization, and revision arbitration (`SessionSnapshot`)

`SessionSnapshot` represents one `(source_id, session_id)` trace at a specific monotonic `revision >= 1`. `SnapshotHeader` omits `records` and is used only for `delta` pushes or same-visibility metadata updates.

- **Key fields:** `session_id`, `source_id`, `harness_type`, `harness_version?`, `normalization?` (`"native" | "normalized" | "unknown"`), `workspace?`, `parent_session_id?`, `forked_from_id?`, `child_sessions?` (`ChildRef[]`), `started_at`, `started_at_source`, `updated_at`, `ended_at?`, `status` (`"running" | "idle" | "completed" | "interrupted" | "unknown"` — never `"failed"`), `revision`, `content_sha256`, `metadata_sha256`, `records` (`AmspRecord[]`), `contexts?`, `tasks?`, `summary?`, `active_skills?`, `skill_evidence?`, `visibility`, `gaps?`, `sync?` (receiver-only), `integrity?` (`{dropped_lines, torn_tail}`), and `raw_path?` (returned only when `include_raw_path: true` and `raw_log` is visible; never opened by the platform).
- **Ordering and limits:** Records are concatenated by ascending shard index and line order, never re-sorted by timestamp. Streaming `partial_*` fragments, expanded `origin` child records, and internal indices are excluded. Single-session caps are `<= 50,000` visible records / `<= 64 MB`; single `traces.push` payload cap is `<= 16 MB` (exceeding returns `413 payload_too_large`).
- **`ChildRef` recursion:** Parent snapshots list direct children only (`{session_id, source_id?, relation, readable, reason?}`). Workbenches pull child trees recursively via `traces.pull` using a `visited` set and default max depth `8`. Cross-source children mark `readable: false, reason: "cross_source"`. Token totals across parent and child sessions must deduplicate if both are sampled.
- **`NormalizedSessionMeta` and five-domain filtering:** `always-retained` keeps the five minimal `session_meta` fields (`session_id`, `provider`, `model_id`, `model_context_window`, `source`) plus structural `event_msg` markers (`task_*`, `request_*`, `compaction_*`, `session_update`, `abort`). `messages` gates `model_msg`, `token_usage`, hooks, and `system_prompt`; `tool_calls` gates tool calls/outputs, `tool_list_ready`, `mcp_connect_*`, and `approval_decision`; `subagents` gates `subagent` pointers; `skill_usage` gates skill evidence; `raw_log` gates `raw_path`, `agent_state`, and `workspace`. Unavailable domains strip those entries before hashing `content_sha256` and never backfill `""` or `0`.

**Three-branch revision merge (for `traces.push` and internal `traces.pull` import):**

1. `revision < stored_revision`: returns `accepted: "stale_ignored"` with `stored_revision` (or `409 snapshot_stale` if `strict: true`). Older revisions never overwrite newer state.
2. `revision == stored_revision`: compares both `content_sha256` and `metadata_sha256`. Exact match returns `accepted: "duplicate"`; any mismatch returns `409 revision_conflict`.
3. `revision > stored_revision`: `mode: "snapshot"` performs an atomic full replacement (mandatory whenever `visibility` changes); `mode: "delta"` enforces `base_revision == stored_revision` (else `409 revision_gap`) and verifies the recomputed merged `content_sha256` (else `409 revision_conflict`).

**Retention and pinning:** Latest `revision` is retained indefinitely; unpinned historical revisions default to a configurable 30-day TTL; revisions pinned by a Benchmark are exempt from cleanup until the referencing Benchmark is deleted. Explicit purge hitting a pinned revision returns `409 revision_pinned`.

### Skill bundles, atomic writeback, and rollback (`SkillBundle`)

`SkillBundle` transfers a self-contained Skill directory: `name` (`^[A-Za-z0-9_-]+$`), `kind: "skill"` (`InstructionBundle` is deferred beyond v1), `description?`, `version?`, `content_sha256`, and `files: Array<{rel_path, encoding: "utf8" | "base64", content}>`.

- **Format and size bounds:** Must contain root `SKILL.md` with valid YAML `name`. `rel_path` uses POSIX `/` and Unicode NFC, rejecting absolute paths, `..`, symlinks, backslashes, and case/NFC collisions. Regular files are written byte-for-byte with mode `0644` (no newline rewriting). Decoded limits: `<= 14 MB`, `<= 200` files, `<= 5 MB` per file, JSON body `<= 20 MB` (`413 skill_too_large`; format errors return `422 skill_invalid_format`).
- **`skills.pull`:** `{agent_id?, names?}` returns `{pulled_at, skills: SkillBundle[]}` with recomputed hashes.
- **`skills.push`:** `{agent_id?, mode: "merge", skills: [SkillBundle], base_hashes, request_id, verification, rollout_stage, backup_before_write: true, dry_run?}`. Protocol `v1` enforces **exactly 1 `SkillBundle` per request**, collection-level `mode: "merge"` (only creates or replaces the named Skill directory without pruning or renaming other host Skills; new Skills use `base_hashes[name] = "absent"`), and `backup_before_write: true` (for both `canary` and `full` audit stages). Response returns `{backup_id?, applied, skipped, conflicts, diffs, bundle_hashes, trust_state, already_applied?}`.
- **Five-step writeback chain:** (1) Bundle format and `content_sha256` self-check; (2) 8-step `VerificationProof` check; (3) `(connection, agent_id, request_id)` idempotency replay (payload mismatch returns `409 request_id_conflict`; already-applied matching candidate hash returns `already_applied: true`); (4) `base_hashes` optimistic lock (`409 skill_conflict_detected` on mismatch); (5) per-Skill lock, staging directory write, atomic `rename` of existing directory to backup, atomic `rename` of staging to target, and backup manifest write (rolling back backup on mid-flight error).
- **`skills.rollback`:** `{backup_id, names?, expected_current_hashes}` checks current disk hashes (`409 skill_conflict_detected` on mismatch; `200 already_restored: true` if already matching backup) and atomically restores the prior version (or deletes newly created directories), incrementing an epoch so prior `request_id` deduplication keys do not block future pushes.

### Canonical hashes, test vectors, and `VerificationProof`

All protocol digests use explicit domain-separation prefixes with NUL (`\0`) separators and RFC 8785 JSON Canonicalization Scheme (JCS):

```text
Session content:   hex(SHA-256("rsi-session-v1\0" || JCS(effective_records)))
Session metadata:  hex(SHA-256("rsi-metadata-v1\0" || JCS(metadata_subset)))
Skill bundle:      hex(SHA-256("rsi-skill-v1\0" || concat_sorted_by_utf8(rel_path)(
                     UTF8(rel_path) || "\0" || ASCII(byte_len) || "\0" || raw_bytes || "\0")))
Benchmark:         hex(SHA-256("rsi-benchmark-v1\0" || concat_sorted_by_utf8(rel_path)(...)))
                   (includes benchmark_config.toml + CASE-*/* regular files; excludes scoreboard.yaml, .jobs/**, dotfiles)
Evaluation ID:     hex(SHA-256("rsi-eval-v1\0" || benchmark_content_sha256 || "\0" ||
                     (bundle_sha256 or "absent") || "\0" || agent_state_version || "\0" ||
                     ASCII(runs_per_case) || "\0" || JCS(metrics)))
Proof integrity:   hex(SHA-256("rsi-proof-v1\0" || JCS(proof_without_proof_sha256)))
```

`metadata_subset` includes `session_id`, `source_id`, `harness_type`, `harness_version`, `normalization`, `workspace`, `parent_session_id`, `forked_from_id`, `child_sessions` (sorted by `session_id`), `started_at`, `started_at_source`, `ended_at`, `status`, `visibility`, `gaps` (sorted by `domain`/`reason`), and `raw_path`, while excluding derived/clock fields (`revision`, `content_sha256`, `metadata_sha256`, `records`, `contexts`, `tasks`, `summary`, `integrity`, `active_skills`, `skill_evidence`, `sync`, `updated_at`) so retryable deliveries keep stable `metadata_sha256`.

**Reference test vectors (6 cases, 13 files):**

- `benchmark_content_sha256`: `69b2080f344fd0952d8e726cd6b9f112fa72c026e7122878c2179a8f6f651e0f`
- `baseline.evaluation_id`: `b4e93e41db7fb9de7a77eafc02c22ae779a224e25ddbd1bfb0a9f788718f787a`
- `candidate.evaluation_id`: `7083dc6bb4a8c256e766382f3125b83f06ec6f3ed480c1f33633ee24d836f34c`
- `proof_sha256`: `85a28ed42a5d44b4bf9e6a267cd0dbde85cad04e5fe235fed844a654213ebbbf`

**Valid `VerificationProof` JSON example:**

```json
{
  "proof_version": "1",
  "target": { "agent_id": "default_agent", "source_id": "codex-dev-laptop", "harness_type": "codex" },
  "benchmark_id": "code-review-basic",
  "benchmark_content_sha256": "69b2080f344fd0952d8e726cd6b9f112fa72c026e7122878c2179a8f6f651e0f",
  "benchmark_status": "published",
  "comparison_basis": "same_model_same_runs",
  "runtime": { "provider": "openai", "model_id": "gpt-5.1-codex", "thinking": "medium" },
  "eval_environment": "target_harness",
  "evaluator": { "kind": "codex_exec", "version": "0.172.0", "isolation": "temporary_codex_home" },
  "baseline": {
    "evaluation_id": "b4e93e41db7fb9de7a77eafc02c22ae779a224e25ddbd1bfb0a9f788718f787a",
    "time": "2026-11-26T16:02:00.000Z",
    "agent_state_version": "as-20261126-01",
    "benchmark_content_sha256": "69b2080f344fd0952d8e726cd6b9f112fa72c026e7122878c2179a8f6f651e0f",
    "bundle_sha256": "dc13b8f4e01a12f4c8704891efce9465b2cddd89dbdd3853a192a71ffb822047",
    "metrics": { "score": 62.5, "cost_usd": 0.012, "duration_ms": 8300, "tokens": { "input": 18000, "output": 4200 } },
    "runs_per_case": 2,
    "data_coverage": {
      "sessions": 6,
      "excluded_sessions": 0,
      "domains": {
        "messages": { "available": 6, "partial": 0, "unavailable": 0, "unknown": 0 },
        "tool_calls": { "available": 6, "partial": 0, "unavailable": 0, "unknown": 0 },
        "skill_usage": { "available": 6, "partial": 0, "unavailable": 0, "unknown": 0 },
        "subagents": { "available": 6, "partial": 0, "unavailable": 0, "unknown": 0 },
        "raw_log": { "available": 6, "partial": 0, "unavailable": 0, "unknown": 0 }
      }
    }
  },
  "candidate": {
    "evaluation_id": "7083dc6bb4a8c256e766382f3125b83f06ec6f3ed480c1f33633ee24d836f34c",
    "time": "2026-11-26T16:21:00.000Z",
    "agent_state_version": "as-20261126-02",
    "benchmark_content_sha256": "69b2080f344fd0952d8e726cd6b9f112fa72c026e7122878c2179a8f6f651e0f",
    "bundle_sha256": "9bc35cd58a69564b3c124abda141f2504606a247e33b5a7ab88d306f3f04aae4",
    "metrics": { "score": 81, "cost_usd": 0.01, "duration_ms": 7100, "tokens": { "input": 17200, "output": 3900 } },
    "runs_per_case": 2,
    "data_coverage": {
      "sessions": 6,
      "excluded_sessions": 0,
      "domains": {
        "messages": { "available": 6, "partial": 0, "unavailable": 0, "unknown": 0 },
        "tool_calls": { "available": 6, "partial": 0, "unavailable": 0, "unknown": 0 },
        "skill_usage": { "available": 6, "partial": 0, "unavailable": 0, "unknown": 0 },
        "subagents": { "available": 6, "partial": 0, "unavailable": 0, "unknown": 0 },
        "raw_log": { "available": 6, "partial": 0, "unavailable": 0, "unknown": 0 }
      }
    }
  },
  "delta": { "score": 18.5, "cost_usd": -0.002, "duration_ms": -1200 },
  "gate_policy": "score_strict",
  "pareto_improved": true,
  "regressions": [],
  "gate_decision": "approved",
  "override": null,
  "candidate_hashes": {
    "review-helper": "9bc35cd58a69564b3c124abda141f2504606a247e33b5a7ab88d306f3f04aae4"
  },
  "proof_sha256": "85a28ed42a5d44b4bf9e6a267cd0dbde85cad04e5fe235fed844a654213ebbbf"
}
```

**Adapter 8-step deterministic verification checklist** (any failure returns `422 verification_gate_failed`; the adapter never re-runs benchmarks):

1. **Version compatible**: verify `proof_version === "1"` and schema support.
2. **Proof integrity**: omit `proof_sha256`, canonicalize with RFC 8785 JCS, and verify SHA-256.
3. **Benchmark locked**: confirm `benchmark_status === "published"` and both sides' `benchmark_content_sha256` match the top-level hash.
4. **Gate satisfied**: `score_strict` requires `delta.score > 0` and `regressions == []`; `pareto` requires `pareto_improved === true` (no comparable non-null metric regresses and at least one strictly improves) and `regressions == []`; or `gate_decision === "override_by_user"` with complete `override` (`approved_by`, `approved_at`, `reason`, `acknowledged_regressions`).
5. **Coverage and symmetry**: automatic `approved` requires `excluded_sessions === 0`, full `available` on `messages` and `tool_calls` (`available === sessions`), and symmetric `runs_per_case >= 2` across all cases.
6. **Target matched**: `target` (`agent_id`, `source_id`, `harness_type`) matches the active connection.
7. **Assets aligned**: `candidate_hashes` keys and recomputed hashes match `skills[]`, every name exists in `base_hashes`, and `baseline`/`candidate` `bundle_sha256` values pair cleanly.
8. **Evaluation IDs consistent**: recompute and verify both `baseline.evaluation_id` and `candidate.evaluation_id`.

### Optional evaluation extension (`eval.run`) and error envelope (`RsiError`)

When `capabilities.eval.run === true`, `POST /eval/run` accepts `{case_id, prompt, workspace_files?, candidate_skills?, timeout_s?}` and returns `{status: "completed" | "failed" | "timeout", session_id, duration_ms, cost_usd?}` from an isolated runner; the full trace is then fetched via `traces.pull(session_id)`.

All error responses use `{error: {code, message, phase, retryable, repair_hint, details}}` with closed `phase` values (`discovery`, `pull_traces`, `push_traces`, `hook`, `skills`, `push`, `rollback`, `eval`, `internal`). `details` and `repair_hint` must never expose private Benchmark rubrics:

| Phase | Codes | HTTP | Retryable | Default recovery |
|---|---|---|---|---|
| Common | `invalid_request`, `protocol_version_unsupported` | `400` | `false` | Fix malformed payload or version |
| Common | `unauthorized`, `permission_denied` | `401` / `403` | `false` | Reauthorize Bearer token or scopes |
| Common | `unsupported_capability` | `501` | `false` | Accept degradation (disable action) |
| Common | `payload_too_large`, `skill_too_large` | `413` | `false` | Enforce session (50k/64 MB), push (16 MB), Skill (14 MB/200 files) caps |
| Resource | `session_not_found`, `revision_not_found`, `hook_not_found`, `backup_not_found` | `404` | `false` | Pull backfill or accept missing resource (`403 session_unreadable` only if enabled) |
| `hook` | `hook_trust_pending`, `hook_write_denied`, `hook_config_corrupted` | `409`/`403`/`500` | `true`/`false`/`true` | Manual `/hooks` trust, accept policy denial, or repair host config |
| `pull_traces` | `source_unavailable`, `normalization_failed`, `not_synced_yet` | `503`/`422`/`409` | `true` | Pull backfill or fix normalizer mapping |
| `push_traces` | `revision_gap`, `revision_conflict`, `snapshot_stale`, `revision_pinned` | `409` | `true`/`false` | Repush full `snapshot`, manual merge, or unpin Benchmark |
| `push` / `skills` | `verification_gate_failed`, `skill_invalid_format`, `unsupported_data` | `422` | `false` | Fix proof/format or manual `override_by_user` |
| `push` | `skill_conflict_detected`, `request_id_conflict`, `target_write_denied` | `409`/`409`/`403` | `true`/`false`/`false` | Manual merge (`skills.pull` + diff), rotate `request_id`, or accept read-only |
| `rollback` | `rollback_failed` | `500` | `true` | Manual recovery or accept degradation |

### Multi-harness adapters, deployment topologies, and first-round validation

**Multi-harness adapters:**

| Harness | Hook style | Session read path | Core adaptation constraints |
|---|---|---|---|
| **Codex CLI** (`0.172.0`) | Command (`hooks.json`) | App Server JSON-RPC (`thread/read`, `thread/turns/list` with `itemsView: "full"`, `sortDirection: "asc"`, `sourceKinds`); transcript fallback | Maps 19 `ThreadItem` variants to AMSP records or `omitted_items` diagnostics; new/modified hooks enter `pending_trust` until `/hooks` approval; `Stop` is turn-level while `SessionEnd` is main-thread only |
| **Claude Code** | Command (`settings.json`) | Native transcript / session store | Never exit `2` (blocks host execution); return `403 hook_write_denied` under `allowManagedHooksOnly` |
| **OpenCode** | In-process JS/TS plugin | Plugin event stream to local buffer | Zero subprocess overhead; empty `stdout`, no behavior modification |
| **Generic HTTP** | Optional per `capabilities` | `/v1` adapter endpoints | Must uphold stable `source_id`, five-domain visibility, and idempotency |
| **Penguin (standalone adapter)** | None (`hooks.install: false`) | Read-only session index and direct AMSP trace shards | Runs as a standalone L2 adapter over Penguin's data directory without modifying Penguin's server process; `normalization: "native"`, `harness_type: "penguin"`, `eval.run: false`; never fabricates `pending_trust` |

**Deployment topologies:** The L3 RSI server and L2 adapters run as separate standalone processes (locally or in containers), completely decoupled from Penguin's main server (`127.0.0.1:7364`). By default, the L3 RSI server binds `127.0.0.1:7373` (owning `~/.penguin/rsi-server/rsi.db` and `blobs/`), and bidirectional L2 adapters bind their own loopback port (default `127.0.0.1:7374`, owning local adapter state and host-side Skill ledgers). Neither process may be exposed directly to the public internet; cross-host links require a TLS reverse proxy or SSH tunnel. Workbenches (`@penguinharness/rsi-workbench`) call the standalone L3 `/admin/v1/*` API over localhost HTTP from their Node-side host handler rather than routing through Penguin's main API. **Bidirectional (`push` + `pull`)** uses `traces.push` for live increments and inbound `traces.pull`, `skills.*`, and `eval.run`. **Outbound-only (`["push"]`, collection-only)** traverses NAT using `traces.push` with `connection` metadata; platform-initiated pull/push actions stay disabled in the workbench.

**First-round Codex CLI 0.172.0 verification contract:** Execute an isolated TypeScript test-fix task on synthetic Skill `review-helper` across 6–8 Benchmark cases (`3 dev + 3 held-out + 2 negative`, symmetric `runs_per_case >= 2`, frozen held-out set and threshold), verifying six end-to-end scenarios: (1) ID discovery & pure `traces.pull`; (2) live incremental push via App Server notifications (B1) and command hook + `/hooks` trust (B2); (3) idempotency, `409 revision_conflict`, `stale_ignored`, `409 revision_gap`, and pinned revision reads; (4) `partial`/`unknown` gaps without `0` coercion, unreadable `ChildRef`, and parent/child token deduplication; (5) `skills.pull`, proof/conflict checks on `skills.push`, `skills.rollback`, and `trust_state`; (6) `v0`/`v1` scoreboard, coverage, and `VerificationProof` consistency.

## Invariants
[invariants]: #invariants

### Non-blocking observation

> However an external harness runs, observation hooks under [the RSI capability model](./PRFC-0028-rsi-api.md#guide-level-explanation) still emit empty standard output, exit cleanly without blocking turns, and never fail an external session when the RSI platform is offline.

This property binds every hook and local collector across harnesses: observation must remain purely passive and decoupled from platform reachability through a persistent local queue. If an observation hook blocks or injects control decisions into the host turn, self-improvement telemetry turns into a reliability hazard for everyday coding sessions.

### Single-writer revision arbitration

> Across both pull and push paths, a logical trace identified by source and session still receives strictly monotonic [versioned snapshot](./PRFC-0028-rsi-api.md#reference-level-explanation) revisions from a single source writer, and older revisions never overwrite newer state.

Both platform-initiated history imports and adapter-initiated pushes share one merge path keyed by revision and dual content/metadata digests, committing transactions before acknowledging. Breaking single-writer ordering or clock-free arbitration lets network reordering or concurrent pull/push cycles corrupt stored session history.

### Explicit gaps without fabrication

> Across all five telemetry domains of a [session snapshot](./PRFC-0028-rsi-api.md#guide-level-explanation), unavailable or unknown domains still omit their payload fields with an explicit gap entry and are never coerced to zero or empty lists.

Visibility distinguishes what was checked and absent from what could not be read or confirmed, while keeping delivery lag separated in sync telemetry and distinguishing installed Skills from loaded or invoked evidence. Fabricating empty values for unobserved domains poisons Benchmark sampling and misleads users about why a Skill appeared unused.

### Proof-gated atomic writeback and rollback

> Before any live Skill directory is modified, [the writeback path](./PRFC-0028-rsi-api.md#reference-level-explanation) still verifies an eight-step deterministic proof, matches baseline directory hashes, creates a restorable backup, and refuses silent overwrites on conflict.

Even when a user supplies an explicit override for regressions, baseline hash matching, candidate digest checks, and staging-to-backup atomic replacement remain mandatory. Without an enforceable verification gate and optimistic locking, an automated loop can deploy unverified regressions or clobber manual edits made concurrently on the host.

### Isolated evaluation rubrics

> Across every failure envelope and repair hint, [benchmark grading details](./PRFC-0028-rsi-api.md#reference-level-explanation) remain isolated from optimization and repair agents.

Structured error envelopes expose actionable phase, error code, and sanitized diagnostic hashes so users and repair agents can resume from checkpoints, while keeping private evaluation cases and scoring rubrics out of the wire error channel. Leaking private grading criteria into agent feedback loops invalidates held-out validation through reward hacking.

## Drawbacks
[drawbacks]: #drawbacks

- **Adapter maintenance per harness:** Each external harness requires a normalizer, hook installer, and golden fixture suite (for instance mapping all 19 Codex `ThreadItem` variants).
- **$O(n)$ snapshot hashing cost:** Recomputing `content_sha256` over up to 50,000 visible records on each push trades CPU work for simplicity over chained incremental digests in `v1`.
- **Whole-bundle replacement overhead:** Requiring full `SkillBundle` directories and single-bundle `merge` pushes avoids partial-patch drift, at the cost of larger payloads and sequential pushes when multiple Skills change.
- **Offline queue disk footprint:** Stopping capture at the local buffer cap (`2 GB` / `14 days`) guarantees no silent eviction, which means prolonged disconnections will intentionally produce `not_captured` gaps.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **Standalone L3 RSI process + symmetric L2 adapters vs. embedding `/api/rsi/v1` inside Penguin's server:** Hosting RSI inside Penguin's HTTP server mixes unrelated auth models (cookies vs. Bearer tokens), forces special-case body limits and error envelopes into Penguin's global HTTP guards, shares `web.db` write locks with interactive chat traffic, conflates L3 platform tables with L2 Skill writeback ledgers, and treats Penguin as a special case rather than a symmetric harness. Running L3 (`127.0.0.1:7373`, `rsi.db`) and L2 adapters (`127.0.0.1:7374`, local `state.db`) as independent processes gives every piece of state a single owner and keeps Penguin's core server completely decoupled.
- **Versioned `SessionSnapshot` vs. raw record stream:** Individual `AmspRecord` entries carry `{timestamp, type, payload, origin?}` without durable per-record primary keys, making per-line deduplication brittle across reconnects and compactions. Snapshots plus monotonic `revision` and dual digests make merge arbitration deterministic.
- **Asymmetric dual paths (`pull` + `push`) vs. push-only or pull-only:** Backfilling pre-existing sessions requires platform-initiated `traces.pull`, while real-time updates without polling require `traces.push`. Sharing one reader and internal receiver import path avoids duplicate storage engines while letting NAT-bound setups degrade gracefully to push-only.
- **Deterministic adapter proof check vs. re-running evals on the adapter:** Re-running Benchmarks on the adapter before `skills.push` would duplicate expensive LLM runs and require embedding the platform's evaluator. Checking canonical JCS digests, benchmark status, symmetry, and baseline hashes keeps the adapter thin and stateless with respect to scoring.
- **Single-bundle `mode: "merge"` vs. `replace`/prune in `v1`:** Allowing `replace` or automated deletion in `v1` risks wiping unrelated user Skills on misconfiguration; deferring `replace`/prune and `InstructionBundle` (`AGENTS.md`) keeps the first release reversible.

## Prior art
[prior-art]: #prior-art

- **AMSP ([PRFC-0018](./PRFC-0018-amsp.md#amsp)) and MMSP:** Provide the normalized event envelope (`session_meta`, `model_msg`, `event_msg`) that `SessionSnapshot` reuses as its payload model across harnesses.
- **RSI Toolkits ([PRFC-0019](./PRFC-0019-rsi-toolkits.md#evaluation-contract)):** Establish `scoreboard.yaml`, `benchmark_config.toml`, and isolated evaluation contracts per optimization algorithm, which RSI API extends across external harnesses via `VerificationProof`.
- **Optimistic concurrency control (`ETag` / CAS) and atomic directory staging:** Standard package managers and configuration managers pair hash-based preconditions (`base_hashes`) with staging-directory `rename` swaps to guarantee crash-safe updates and rollback.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **AMCP mapping:** Canonical mapping samples from external AMCP payloads to `AmspRecord` remain pending and may adjust field-level normalization rules.
- **Standard conformance test vectors:** Complete fixture sets covering `SessionSnapshot` dual digests and `SkillBundle` hashes beyond the core `VerificationProof` vector remain to be frozen in a shared conformance suite.
- **Retention and governance details:** Default TTL policies (`30 days`) for unpinned historical revisions, explicit purge workflows, and cross-project retention governance need final ownership.
- **Cross-process host Skill write coordination:** When a standalone L2 adapter writes a host Skill directory concurrently with manual UI edits by the host harness, optimistic `base_hashes` checks catch conflicting states before swap; whether to standardize an advisory lockfile protocol across harnesses remains open.

## Future possibilities
[future-possibilities]: #future-possibilities

- **Chained incremental snapshot hashes:** Replace $O(n)$ full-record hashing with Merkle/chained digests for sessions exceeding 50,000 records.
- **Token-level streaming capture and multi-session batching:** Extend `traces.push` beyond turn-level snapshots once real-time telemetry needs finer granularity.
- **`InstructionBundle` and `replace`/prune support:** Introduce a dedicated model for `AGENTS.md` managed blocks, plus multi-bundle `skills.push` with explicit deletion manifests and per-directory base hashes.
- **Push-only reverse command channel and black-box scoreboard wire API:** Support queued Skill pull/push commands over outbound-only tunnels and standardized `eval.result`/`eval.submit` endpoints for black-box evaluation runners.

---

## Changes

### v1.0.0

- Initial version
