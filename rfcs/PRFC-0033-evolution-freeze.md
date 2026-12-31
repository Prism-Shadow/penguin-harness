# PRFC-0033 Post-Deployment Evolution Freeze

[中文版](PRFC-0033-evolution-freeze.zh.md)

- Feature Name: `evolution-freeze`
- Start Date: 2026-12-24
- Category: Harness / Agent
- Related: [PRFC-0009](./PRFC-0009-sandbox.md) "Sandbox", [PRFC-0019](./PRFC-0019-rsi-toolkits.md) "RSI Toolkits", [PRFC-0003](./PRFC-0003-plugin.md) "Plugin", [PRFC-0020](./PRFC-0020-agent-workbench.md) "Agent Workbench"

## Summary
[summary]: #summary

PenguinHarness is designed for recursive self-improvement: an Agent's prompts, memory, skills, tools, hooks, schedules, and attached workbenches live on disk under `agent_state/`, and every model context open reloads that directory so improvements made during one turn or training run take effect on the next. Enterprise production deployments require the opposite guarantee once an Agent passes acceptance and enters service: **post-deployment evolution freeze**.

This RFC maps the security and self-modification surfaces of PenguinHarness and defines a fail-closed, defense-in-depth **Evolution Freeze** mechanism with four parts:

1. **A crisp storage boundary** separating the **Frozen State Surface** (`agent_state/` and its integrity metadata) from **Writable Runtime Ephemera** (`traces/`, `scratchpad/`, `app/`, `workspaces/`, `snapshots/`, and runtime sockets).
2. **A canonical Freeze Seal** stored alongside the Agent (`evolution_freeze.json`), a Project-level durable freeze commitment (`<projectDir>/evolution_freeze_registry.json`, mode `0600`), and an append-only audit log (`evolution_freeze_audit.jsonl`), verified fail-closed across restarts and on every model context open with distinct named failures for missing seals, malformed or mismatched seals, and state drift.
3. **Four layered enforcement gates** covering the server control plane (`403 human_required` for freeze transitions, `423 Locked` for state writes), context-open prompt and memory read-only shaping, core pre-IO file/hook/RSI-toolkit guards, and mandatory [PRFC-0009](./PRFC-0009-sandbox.md) OS sandbox confinement that refuses silent fallback to unconfined execution.
4. **An explicit two-tier trust boundary** distinguishing what the harness enforces against an Agent and local API callers (Tier 1) from multi-user operator separation that requires OS account or read-only mount isolation (Tier 2).

## Motivation
[motivation]: #motivation

### Self-evolution and production compliance pull in opposite directions

During development and RSI optimization, mutating `agent_state/` at runtime is a core feature. Every model context opener — Session creation, post-compaction context rotation, and closed-context resume — reads `system_config.yaml`, `AGENTS.md`, installed skills, memory indexes, installed hook packages, and scheduled task names from disk so edits made during one context land cleanly in the next.

In regulated or enterprise production environments, that exact reload loop becomes an unapproved change vector. Once an Agent has been audited, red-teamed, and approved for production release, operators need a verifiable guarantee that:

- prompt injections or adversarial user inputs cannot rewrite `AGENTS.md`, poison `MEMORY.md`, drop executable scripts into `memory/`, or register new skills, tools, or MCP servers;
- post-run hooks, automatic worktree memory merges, scheduled tasks, or background RSI optimization jobs cannot silently alter deployed behavior;
- any out-of-band tampering on disk is detected before a model context opens rather than silently absorbed into the next prompt.

### Security and mutation surfaces in PenguinHarness today

A systematic audit of PenguinHarness identifies **seven distinct mutation and privilege-escalation surfaces** that a post-deployment lock must address together rather than piecemeal:

| Surface | On-disk / Runtime Path | Why it threatens post-deployment stability |
| --- | --- | --- |
| 1. Prompt and config drift | `agent_state/system_config.yaml`, `agent_state/AGENTS.md` | Modifying instructions, `system_prompt` templates, tool definitions, `max_turns`, or compaction rules alters every subsequent model context on the next rotation or Session open. |
| 2. Memory poisoning and executable topic scripts | `agent_state/memory/user/`, `agent_state/memory/<workspace_key>/` | `MEMORY.md` indexes enter every future prompt, and topic subdirectories store arbitrary scripts invoked via `exec_command` — giving memory writes the effective trust level of a self-authored Skill. Worktree memory auto-merge also writes into `memory/` automatically during Session setup. |
| 3. Skill, tool, and MCP self-modification | `agent_state/skills/`, `agent_state/tools/`, MCP entries in `system_config.yaml` | Installing or editing skills or adding unvetted MCP servers silently expands executable capabilities for every user who invokes the Agent. |
| 4. Host-side hooks and scheduled tasks | `agent_state/hooks/`, `agent_state/schedule/` | Installed hooks (`pre_tool_use`, `stop`, `user_prompt`) run as host-side subprocesses outside the LLM tool loop (including continual-learning hooks). Scheduled tasks run with the authority of the human who saved them until modified, turning schedule tampering into durable privilege persistence. |
| 5. RSI evolution toolkits | Learning slots and optimizers ([PRFC-0019](./PRFC-0019-rsi-toolkits.md)) | Optimization runs deliberately mutate prompts, skills, memory, or hooks inside `agent_state/`; without an explicit freeze gate, an automated tuning job can overwrite a live production Agent. |
| 6. Workbench and HMR drift | `agent_state/workbenches/`, plugin/HMR updates ([PRFC-0020](./PRFC-0020-agent-workbench.md), [PRFC-0003](./PRFC-0003-plugin.md), [PRFC-0002](./PRFC-0002-hmr.md)) | Attached workbench code lives under `agent_state/workbenches/` (distinct from operational data under `app/`). Uncontrolled workbench updates or hot-pushed behavior changes can drift an otherwise locked Agent. |
| 7. Sandbox bypass, symlink escape, and local API token escalation | `danger-full-access` Sessions, file-tool symlink following, `<root>/api-token`, `<root>/web.db`, `.project_config.toml` | File tools follow symlinks when writing atomically so user-linked configs work, meaning a symlink planted in a writable Workspace can redirect writes into `agent_state/` when unconfined. Worse, an unconfined process under the same OS user can read `api-token` or `web.db`, mint a session, or mutate files directly. |

### Why existing primitives alone are insufficient

PenguinHarness already provides strong building blocks: [PRFC-0009](./PRFC-0009-sandbox.md) confines Sessions with OS sandboxes (`workspace-write` keeps `agent_state/` read-only by default), and sensitive server routes reject the local `api-token` with `403 human_required`. However, three gaps prevent those primitives from serving as a compliance freeze:

- **Sandbox confinement is switchable and per-Session**: a Session started under `danger-full-access` ("Full Access") or on a host where the sandbox toggle is off leaves `agent_state/` writable to both shell commands and file tools.
- **No cryptographic integrity contract exists at context open**: nothing distinguishes an intact deployed Agent from one whose `AGENTS.md`, `memory/`, or `hooks/` was altered between Sessions, and nothing prevents a host-side hook, worktree memory merge, or RSI toolkit from writing to `agent_state/`.
- **Default prompts actively encourage self-modification**: the default memory prompt instructs the model to create and update `MEMORY.md` and topic files inside `agent_state/memory/`, which induces repeated futile write attempts when the directory is locked.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Two-tier trust model: what the harness enforces vs. what the OS enforces

PenguinHarness's security model starts from an honest axiom: **reading the data root is ownership**. Any process running unconfined under the same OS account as the server can read `web.db`, `api-token`, and `.project_config.toml`. Evolution Freeze does not pretend to break OS permissions within one account; instead, it defines two clear tiers:

- **Tier 1 — Runtime Confinement (Harness-enforced)**: protects a frozen Agent from itself (prompt injection, tool calls, symlink escapes, subagents), from its own hooks and scheduled tasks, from RSI toolkits, and from non-human local `api-token` callers. Every write path into `agent_state/` is gated, every Session is forced into an active [PRFC-0009](./PRFC-0009-sandbox.md) sandbox, and every model context open verifies the Freeze Seal fail-closed.
- **Tier 2 — Operator Separation (OS and deployment-enforced)**: separates hostile human operators who share a host (for example, preventing a local user from editing `evolution_freeze.json` or running `unfreeze`). Enterprises that need Tier 2 run the PenguinHarness server under a dedicated service account, keep separate data roots per environment (staging vs. production), and optionally bind-mount `agent_state/` and `evolution_freeze.json` read-only from an immutable release artifact signed by CI/KMS.

### What freezes and what stays writable

Freezing an Agent must lock everything that defines its **identity, instructions, memory, capabilities, and automation** without breaking ordinary task execution, observability, or workbench data persistence:

```text
<root>/projects/<projectId>/
├── evolution_freeze_registry.json   [FROZEN-CONTROL — Project-level durable freeze commitment, mode 0600, write-denied]
└── agents/<agentId>/
    ├── agent_state/                 [FROZEN — sealed & write-denied]
    │   ├── system_config.yaml       (prompt template, tools, MCP, model/compaction config)
    │   ├── AGENTS.md                (instructions & evolved policy)
    │   ├── .vault.toml              (digest-sealed; contents never logged or exposed)
    │   ├── skills/**                (installed & learned skills)
    │   ├── tools/**                 (tool definitions)
    │   ├── memory/**                (user & workspace indexes, topics, topic scripts)
    │   ├── hooks/**                 (installed hook packages)
    │   ├── schedule/**              (scheduled task definitions)
    │   └── workbenches/<id>/**      (workbench source & assets; host runtime `.build/**`, `.harness/**`, `state.json`, `state.json.penguin-tmp<random>` excluded)
    ├── evolution_freeze.json        [SEAL — write-denied to Agent/tools; human-admin managed]
    ├── evolution_freeze_audit.jsonl [APPEND-ONLY AUDIT — write-denied to Agent/tools]
    ├── runtime_cache/               [HOST-ONLY — trusted host-managed workbench compiled JS, `.harness/` types & `status.json`; write-denied to Agent/sandbox]
    ├── traces/                      [WRITABLE — session audit traces]
    ├── scratchpad/                  [WRITABLE — per-session scratch & handoff files]
    ├── app/                         [WRITABLE — non-executable workbench operational data, cache, and Tier 2 canonical `state.json`]
    ├── workspaces/                  [WRITABLE — subject to PRFC-0009 sandbox preset]
    └── snapshots/                   [WRITABLE — operator snapshots]
```

Besides the existing `host.dataPaths()` folders — persistent operational data and disposable caches under `<agentDir>/app/` (`dataDir = <agentDir>/app/data/<workbenchId>`, `cacheDir = <agentDir>/app/cache/<workbenchId>`) plus the short-path runtime folder under `<root>/run/` (`stateDir = <root>/run/<runSegment(projectId)>/<runSegment(agentId)>/<runSegment(workbenchId)>` for Unix sockets, pipes, and locks; see `packages/core/src/state/paths.ts`) — PenguinHarness's mutable workbench loader writes three host-managed runtime artifacts inside `agent_state/workbenches/<id>/`: compiled output and load status under `.build/` (including `.build/status.json` updated on every load via `writeLoadStatus`), generated harness type declarations under `.harness/` (including `.harness/ui/` updated on first load and TSX UI compilation via `installHarnessTypes` / `compileWorkbenchUi`), and the workbench's own JSON document `state.json` staged via `state.json.penguin-tmp<random>` (`library/workbench/src/store.ts`). Under Evolution Freeze, these host-managed runtime artifacts are strictly separated from sealed workbench code so first-time loads, reloads, business-state writes, and freeze/unfreeze transitions never cause false tampering or split-brain state:

- **Sealed source**: workbench source and static assets (`package.json`, `index.ts`, `ui/**`, static assets, installation markers, and any user/source file such as a fixed-name `state.json.tmp`) are hashed into `entries` and locked against modification (`423 Locked` `evolution_frozen` at the control plane; `EvolutionFreezeWriteDeniedError` in Agent file tools).
- **Manifest exclusion (aligned with `store.ts`)**: only host-managed workbench runtime paths — `workbenches/<id>/.build/**`, `workbenches/<id>/.harness/**`, `workbenches/<id>/state.json`, and `workbenches/<id>/state.json.penguin-tmp<random>` (matching `TMP_SUFFIX = ".penguin-tmp"` plus random suffix; **never** fixed-name `state.json.tmp`) — are excluded from `entries`. Symlinks anywhere under `agent_state/` (including excluded runtime paths) remain forbidden at freeze time and are treated as tampering at verify time, and Agent file tools remain write-denied across all of `agent_state/`.
- **First-time workbench load & trusted host-only compile cache (never Agent-writable `app/`)**: workbenches installed before freeze that have never been loaded yet do not require pre-warming inside `agent_state/`. When an Agent is frozen, `WorkbenchService` loads each workbench from its verified sealed source and writes generated `.harness/` types (including `.harness/ui/` for TSX pages), compiled JS output, and load status (`status.json`) exclusively to a **trusted host-only directory** outside both `agent_state/` and Agent-writable `app/` (`<agentDir>/runtime_cache/workbenches/<id>/`, write-denied to Agent file tools and OS sandbox presets). Before executing any cached build output, the host verifies its SHA-256 digest against a host-recorded manifest bound to the sealed source revision; if the cache entry is missing, unverifiable, or mismatched, the host discards it and recompiles from the verified sealed source. (In Tier 1 deployments where `agent_state/` is writable by the host process, existing `.build/` and `.harness/` paths remain excluded from `entries`, while executable loads still follow the same host-only integrity check or rebuild from sealed source.)
- **Single-source-of-truth `state.json` continuity across freeze and unfreeze**:
  - In **Tier 1** (host-writable `agent_state/`), `WorkbenchHost.getState` / `setState` continues reading and atomically writing the single canonical `agent_state/workbenches/<id>/state.json` (via `state.json.penguin-tmp<random>`), which is excluded from `entries` and write-denied to Agent tools. Because freeze and unfreeze both operate on that exact same file, state never diverges (`41 -> freeze -> 42 -> unfreeze -> 42 -> 43 -> re-freeze -> 43`).
  - In **Tier 2** (OS read-only bind-mount of `agent_state/`), PRFC-0033 introduces a **new persistent state path** at `<agentDir>/app/state/workbenches/<id>/state.json` — distinct from the existing short-path runtime `host.dataPaths().stateDir` under `<root>/run/` (sockets, pipes, and locks) — as the single canonical state file across both frozen and unfrozen lifecycles: on first access when absent it seeds once (read-only) from any pre-freeze `agent_state/workbenches/<id>/state.json`, and once created both frozen and unfrozen runs read and atomically write `<agentDir>/app/state/workbenches/<id>/state.json` (never attempting to write back into the read-only `agent_state/` mount). This guarantees that after unfreezing and restarting the workbench continues from `42` to write `43` (never reverting to `41`), and re-freezing after writing `43` always reads `43`.

### Enterprise lifecycle: Train, Freeze, Serve, Re-release

Evolution Freeze turns production governance into a clear four-step workflow:

1. **Evolve and validate in staging**: run RSI toolkits, prompt edits, memory curation, and benchmark gates against a mutable Agent (or cloned staging Agent) until acceptance passes.
2. **Freeze**: a signed-in human administrator freezes the Agent with a reason and optional snapshot/Git reference. The harness verifies there are no symlinks inside `agent_state/`, computes the canonical SHA-256 manifest, writes `evolution_freeze.json` atomically, appends a `freeze` entry to `evolution_freeze_audit.jsonl`, and atomically commits `{ frozen: true, surface_root_digest }` for the Agent in `<projectDir>/evolution_freeze_registry.json` (mode `0600`).
3. **Serve under confinement**: every Session opening a model context verifies the Freeze Seal before reading `agent_state/`. Sessions refuse unconfined (`danger-full-access`) execution, suppress memory-write prompts, disable automatic worktree memory merges, guard file tools against direct and symlinked writes into frozen paths, and reject server API mutations to `agent_state/` with `423 Locked`.
4. **Controlled update**: operators do not edit a frozen Agent in place. Either they evolve a cloned staging Agent and promote a newly sealed release, or an administrator explicitly executes `unfreeze` (requiring human sign-in and a mandatory audit reason), applies the audited change, and re-freezes with a new seal.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### State machine and durable restart determination

To guarantee fail-closed enforcement across server restarts even when no global `require_frozen` deployment flag is configured, an Agent's "must-be-frozen" commitment is **not** inferred solely from whether `<agentDir>/evolution_freeze.json` happens to exist on disk. Otherwise, deleting `evolution_freeze.json` before a restart would silently downgrade a frozen Agent back to `Mutable`.

#### Where "must-be-frozen" is durably persisted

1. **Primary durable commitment — Project Freeze Registry (`<projectDir>/evolution_freeze_registry.json`, mode `0600`)**:
   - Lives at Project scope outside `<agentDir>/` and separate from `.project_config.toml` (so routine model/provider config updates never race with or touch freeze commitments, and deleting files inside `<agentDir>/` cannot erase the commitment).
   - Written atomically via temp-file + `fsync` + `rename` with `followSymlinks: false`, recording per frozen Agent both the file-manifest digest **and** the administrator-approved freeze `policy` plus its canonical `policy_digest` (SHA-256 over the sorted-key canonical serialization of `{ allow_vault_updates, hooks_policy, memory_mode, require_sandbox }`):
     `{ schema_version: 1, project_id, agents: { "<agent_id>": { frozen: true, surface_root_digest, policy, policy_digest, frozen_at, frozen_by, reason } } }`.
   - Binding **both** `surface_root_digest` and `policy` / `policy_digest` in the Project registry defeats both file-manifest seal substitution and **policy-only tampering**: if `agent_state/` files remain untouched (`surface_root_digest` still matches) while any policy field in `evolution_freeze.json` (such as `memory_mode`, `hooks_policy`, `require_sandbox`, or `allow_vault_updates`) is altered relative to the administrator-approved entry in `evolution_freeze_registry.json` (or if `policy`/`policy_digest` is missing/corrupted), verification on restart or context open fails closed with `EvolutionFreezeInvalidSealError`.
2. **Defense-in-depth corroboration — Audit Log terminal transition (`<agentDir>/evolution_freeze_audit.jsonl`)**:
   - Verification also inspects the latest lifecycle transition (`freeze` vs. `unfreeze`) in `evolution_freeze_audit.jsonl`. An unclosed `freeze` transition (no subsequent `unfreeze`) independently marks the Agent as expected-to-be-frozen, and a malformed or symlinked registry/audit file fails closed with `EvolutionFreezeInvalidSealError`.
3. **Optional environment-wide policy — Host / deployment policy (`require_frozen`)**:
   - Production hosts may additionally enforce a host-level `require_frozen` policy (or Tier 2 read-only mount / KMS attestation) that requires every Agent on that host to carry a valid Freeze Seal regardless of per-Agent `unfreeze`.

#### Crash-safe write and clear ordering (when "must-be-frozen" can be cleared)

- **Setting "must-be-frozen" (`freeze`)**:
  1. Write `<agentDir>/evolution_freeze.json` atomically.
  2. Append a `freeze` transition to `<agentDir>/evolution_freeze_audit.jsonl`.
  3. Atomically record the Agent's `{ frozen: true, surface_root_digest, policy, policy_digest, ... }` entry in `<projectDir>/evolution_freeze_registry.json`.
  - A crash after step 1, 2, or 3 already leaves the Agent safely frozen on restart; a crash before step 1 leaves it cleanly `Mutable`.
- **Clearing "must-be-frozen" (`unfreeze` — the sole authorized exit)**:
  - The durable commitment can **only** be cleared by an authenticated human administrator executing `unfreeze` with a mandatory non-empty audit reason (`403 human_required` for local `api-token` or any non-human actor).
  - Reverse crash-safe order:
    1. Append the `unfreeze` transition (actor, timestamp, reason, previous `surface_root_digest`) to `<agentDir>/evolution_freeze_audit.jsonl`.
    2. Remove `<agentDir>/evolution_freeze.json`.
    3. Atomically remove `<agent_id>` from `<projectDir>/evolution_freeze_registry.json`.
  - A crash between steps 1 and 2 leaves both the registry commitment and seal intact (`Frozen (Verified)`); a crash between steps 2 and 3 leaves the registry commitment active without a seal (`Frozen (Compromised / Unverified)` -> fails closed until the administrator re-runs `unfreeze`). Only after step 3 completes does the Agent return to `Mutable`.
  - **Incident recovery for lost/corrupt seals**: if a frozen Agent's seal is lost or corrupted while its registry commitment (or unclosed `freeze` audit record) remains active, an authenticated human administrator can run an audited recovery `unfreeze` (explicit recovery flag + mandatory reason, logged with `recovered_missing_seal: true`) to clear the commitment and re-freeze from a verified state.

#### Effective state determination across restarts

An Agent is declared **expected-to-be-frozen** whenever **any** of the following holds: (a) `<projectDir>/evolution_freeze_registry.json` has an active entry for `<agent_id>`, (b) `<agentDir>/evolution_freeze_audit.jsonl`'s latest lifecycle transition is `freeze`, (c) host/deployment policy sets `require_frozen`, or (d) `<agentDir>/evolution_freeze.json` exists on disk.

| Durable commitment (registry / unclosed `freeze` audit) | Host `require_frozen` policy | `<agentDir>/evolution_freeze.json` | State after restart | Required runtime behavior |
| --- | --- | --- | --- | --- |
| Absent (never frozen, or cleared by authorized `unfreeze`) | `false` | Absent | **`Mutable`** | Normal mutable execution; all existing PenguinHarness behaviors unchanged. |
| Present (or `false` with valid seal present) | Any | Present, valid, both `surface_root_digest` and `policy`/`policy_digest` match registry (if present), and manifest matches `agent_state/` | **`Frozen (Verified)`** | Runs under four-layer frozen confinement using the verified policy; all `agent_state/` mutations denied. |
| Present | `false` or `true` | **Absent / unreadable** | **`Frozen (Compromised / Unverified)`** | **Fail closed**: throw `EvolutionFreezeMissingSealError`, log `verify_failed`, refuse context open. |
| Absent | `true` | **Absent / unreadable** | **`Frozen (Compromised / Unverified)`** | **Fail closed**: throw `EvolutionFreezeMissingSealError`, log `verify_failed`, refuse context open. |
| Any | Any | Present, but malformed, symlink, wrong identity, `surface_root_digest` or `policy`/`policy_digest` mismatch vs. registry, or `agent_state/` drift | **`Frozen (Compromised / Unverified)`** | **Fail closed**: throw `EvolutionFreezeInvalidSealError` or `EvolutionFreezeTamperedError`, log `verify_failed`, refuse context open. |

#### Worked restart examples

1. **Never frozen (`research-bot`)**:
   - `freeze` has never been run on `research-bot`. `<projectDir>/evolution_freeze_registry.json` has no entry for `research-bot` (or does not exist), `evolution_freeze_audit.jsonl` has no `freeze` event, host policy `require_frozen` is `false`, and `evolution_freeze.json` is absent.
   - **After restart**: verification returns **`Mutable`**. Sessions, memory updates, and RSI toolkits operate normally.
2. **Frozen, then seal missing across restart (`prod-support`)**:
   - An administrator previously ran `freeze` on `prod-support`, leaving `<projectDir>/evolution_freeze_registry.json` intact and complete with `agents["prod-support"] = { frozen: true, surface_root_digest: "a1b2...", policy: { memory_mode: "read_only", hooks_policy: "disabled", require_sandbox: true, allow_vault_updates: false }, policy_digest: "c3d4..." }` and an unclosed `freeze` event in `evolution_freeze_audit.jsonl`. Host-level `require_frozen` is `false`.
   - Before a server restart, **only** `<agentDir>/evolution_freeze.json` is deleted or moved without running `unfreeze` (the registry entry and its `policy` / `policy_digest` remain intact).
   - **After restart**: before opening any model context or scheduled task, verification reads the complete registry record (and the unclosed `freeze` record in `evolution_freeze_audit.jsonl`), determines `prod-support` must be frozen, finds `evolution_freeze.json` absent, and **fails closed** with `EvolutionFreezeMissingSealError` while recording `verify_failed` in the audit log. Even if `evolution_freeze_audit.jsonl` were also deleted, the intact `evolution_freeze_registry.json` entry still enforces `EvolutionFreezeMissingSealError`. By contrast, if `evolution_freeze.json` is present on disk but **corrupted** (malformed JSON, truncated, or a symlink), or replaced with a forged seal whose `surface_root_digest` or `policy`/`policy_digest` disagrees with `evolution_freeze_registry.json`, verification fails closed with `EvolutionFreezeInvalidSealError` (see the failure-mode table below).
3. **Authorized unfreeze (`prod-support` maintenance window)**:
   - An authenticated human administrator executes `unfreeze` on `prod-support` with reason `"CHG-2026-042: update compliance prompt"`. The control plane appends an `unfreeze` event to `evolution_freeze_audit.jsonl`, removes `evolution_freeze.json`, and atomically deletes `agents["prod-support"]` from `<projectDir>/evolution_freeze_registry.json`.
   - **After restart**: `evolution_freeze_registry.json` has no active entry for `prod-support`, the latest lifecycle transition in `evolution_freeze_audit.jsonl` is `unfreeze` (preserving full audit history), and `evolution_freeze.json` is absent.
     - When host policy `require_frozen` is `false`, `prod-support` cleanly starts in **`Mutable`** state so operators can apply audited changes and re-freeze.
     - When host/deployment policy `require_frozen` is `true` (e.g. a production-only host), execution remains blocked with `EvolutionFreezeMissingSealError` until the administrator re-freezes the Agent with a new valid seal.
4. **Files unchanged, seal policy tampered across restart (`prod-support` policy drift — acceptance case)**:
   - An administrator freezes `prod-support` with `policy: { memory_mode: "disabled", hooks_policy: "disabled", require_sandbox: true, allow_vault_updates: false }`. Both `surface_root_digest` and `policy` / `policy_digest` are persisted in `<projectDir>/evolution_freeze_registry.json`.
   - Before restart, every file inside `agent_state/` remains byte-for-byte unchanged (so `surface_root_digest` still verifies against `agent_state/`), but `<agentDir>/evolution_freeze.json` is modified to relax `memory_mode` to `"read_only"` or `hooks_policy` to `"read_only_verified"`.
   - **After restart (acceptance expectation)**: verification recomputes the canonical `policy_digest` and compares `seal.policy` against `<projectDir>/evolution_freeze_registry.json`, detects the policy mismatch despite unchanged files, **fails closed** with `EvolutionFreezeInvalidSealError`, appends `verify_failed` to `evolution_freeze_audit.jsonl`, and refuses to open the model context or start/resume any Session.
5. **Frozen Agent first-loads/reloads a workbench and preserves business state across freeze, unfreeze, and re-freeze (`prod-support` with `ops-board`)**:
   - An administrator installs `agent_state/workbenches/ops-board/` (including initial `state.json = { ticketCount: 41 }`, `package.json`, `index.ts`, `ui/App.tsx`, and a source file `state.json.tmp`, without having loaded the workbench yet) and freezes `prod-support` (`package.json`, `index.ts`, `ui/App.tsx`, and `state.json.tmp` are hashed into `entries`; `.build/**`, `.harness/**`, `state.json`, and `state.json.penguin-tmp<random>` are excluded).
   - After a server restart, `WorkbenchService` verifies the freeze seal, first-loads `ops-board` from sealed source (generating `.harness/`, `.harness/ui/`, compiled JS, and `status.json` in host-only `<agentDir>/runtime_cache/workbenches/ops-board/`), reads `ticketCount: 41`, and handles user actions calling `host.setState({ ticketCount: 42 })`. Subsequent `verify` calls and Session opens still return **`Frozen (Verified)`**.
   - An authorized administrator then executes `unfreeze` and restarts the server: `ops-board` reads `ticketCount: 42` (never reverting to `41`), and updates business state via `host.setState({ ticketCount: 43 })`. The administrator re-freezes `prod-support` and restarts again: `ops-board` reads `ticketCount: 43` and `verify` returns **`Frozen (Verified)`**.
   - Conversely, editing `agent_state/workbenches/ops-board/index.ts`, modifying fixed-name `agent_state/workbenches/ops-board/state.json.tmp`, or placing a symlink at `agent_state/workbenches/ops-board/state.json` or inside `.build/` fails closed with `EvolutionFreezeTamperedError`.

### Canonical Freeze Seal format

The freeze seal lives outside `agent_state/` at `<agentDir>/evolution_freeze.json` so sealing does not mutate the directory it hashes. It is written atomically via temp-file + `fsync` + `rename` with mode `0644` (or `0600` when configured for strict single-user deployments).

A v1 seal records:

- `schema_version`: `1`
- `project_id`, `agent_id`: bound identity so a seal copied from another Agent fails verification
- `frozen_at`: ISO-8601 UTC timestamp
- `frozen_by`: authenticated human actor identifier (never `"agent"` or `"api-token"`)
- `reason`: non-empty human-supplied change-control reason (for example, a release ticket or audit ID)
- `source_snapshot_ref`: optional snapshot ID or `agent_state.git` commit SHA
- `policy`:
  - `memory_mode`: `"read_only"` (default — inject existing `MEMORY.md` indexes read-only, suppress write instructions) or `"disabled"` (omit memory from context entirely)
  - `hooks_policy`: `"disabled"` (default — no installed hooks run while frozen) or `"read_only_verified"` (only sealed hooks may run, confined with post-hook seal verification)
  - `require_sandbox`: `true` (mandatory in v1; frozen Agents refuse unconfined Sessions)
  - `allow_vault_updates`: `false` (default — `.vault.toml` is sealed; setting `true` excludes `.vault.toml` from the manifest so credential rotation does not require unfreezing while still keeping `.vault.toml` write-denied to the Agent)
- `hash_algorithm`: `"sha256"`
- `surface_root_digest`: SHA-256 hex digest over the canonical newline-delimited serialization of sorted entries (`<posix_rel_path>\0<entry_kind>\0<size>\0<sha256>\n`)
- `entries`: sorted array of `{ path, sha256, size }` for every regular file under `agent_state/` excluding host-managed workbench runtime artifacts (`workbenches/<id>/.build/**`, `workbenches/<id>/.harness/**`, `workbenches/<id>/state.json`, `workbenches/<id>/state.json.penguin-tmp<random>` — never fixed-name `state.json.tmp`) and, when `policy.allow_vault_updates` is `true`, `.vault.toml`
- `signature`: optional detached enterprise signature envelope (`{ key_id, algorithm, value }`) over the canonical payload excluding `signature`, allowing CI/KMS attestation

#### Canonicalization and symlink rules

- Relative paths are normalized to POSIX `/` separators and sorted lexicographically by UTF-8 code point order so seals are identical across Linux, macOS, and Windows.
- Symbolic links anywhere inside `agent_state/` are **rejected at freeze time and treated as tampering at verify time**. Allowing a symlink inside a frozen tree would let an external writable file silently change Agent behavior without altering the link itself.
- Empty directories and host-managed workbench runtime artifacts (`workbenches/<id>/.build/**`, `workbenches/<id>/.harness/**`, `workbenches/<id>/state.json`, `workbenches/<id>/state.json.penguin-tmp<random>`) are excluded from `entries`; fixed-name `state.json.tmp` remains sealed as potential workbench source. Only sealed regular files determine `surface_root_digest`, while the no-symlink rule still applies across the entire `agent_state/` tree (including excluded runtime paths).
- `.vault.toml` is hashed by bytes when included in the manifest, and **neither the seal nor any error message or audit log may ever include file contents or secret values**.

### Verification timing and distinct failure modes

Following [PRFC-0023](./PRFC-0023-harness-meta.md), every freeze failure is a distinct, typed, fail-closed error rather than a silent fallback to mutable mode:

| Error | Trigger | Required Behavior |
| --- | --- | --- |
| `EvolutionFreezeMissingSealError` | Durable commitment (`evolution_freeze_registry.json` or unclosed `freeze` audit transition) or host/caller `require_frozen` policy marks the Agent frozen, but `evolution_freeze.json` is absent or unreadable. | Refuse context open; record `verify_failed` audit event. |
| `EvolutionFreezeInvalidSealError` | `evolution_freeze.json` (or `evolution_freeze_registry.json` / `evolution_freeze_audit.jsonl`) is a symlink or malformed JSON, has unsupported `schema_version`, mismatched `project_id`/`agent_id`, broken or registry-mismatched `surface_root_digest`, registry-mismatched or missing `policy`/`policy_digest` (even when `agent_state/` files are unchanged), or invalid detached signature. | Refuse context open; never treat as unfrozen. |
| `EvolutionFreezeTamperedError` | One or more files under `agent_state/` were added, removed, modified, or replaced with a symlink relative to the sealed manifest. | Refuse context open; report exact relative paths (`added`, `removed`, `modified`, `symlinks`) without leaking file content. |
| `EvolutionFreezeUnconfinedSessionError` | Caller attempts to start or resume a Session on a frozen Agent with `danger-full-access`, sandbox disabled, no enforceable OS sandbox backend, or a host/backend that cannot guarantee control credentials (`<root>/api-token`, `<root>/web.db`, auth stores, `PENGUIN_API_TOKEN`) are unreadable to frozen processes or equivalently isolated (e.g., `sandbox-dsh` lacking `mask-paths`). | Refuse Session start and resume; record `unconfined_refused` audit event; never silently downgrade to read-only-only or unconfined execution. |
| `EvolutionFreezeWriteDeniedError` | A file tool, hook, RSI toolkit, or Agent-scoped operation attempts to create, edit, or delete a path resolving into `agent_state/`, `evolution_freeze.json`, `evolution_freeze_audit.jsonl`, or `<projectDir>/evolution_freeze_registry.json`. | Refuse before any filesystem I/O; record denied write path in audit log. |

Verification runs at **four lifecycle checkpoints**:

1. **Before every model context open**: Session creation, post-compaction context rotation, and closed-context resume — before reading `system_config.yaml`, `AGENTS.md`, skills, memory, hooks, or schedules.
2. **Before executing any scheduled task** targeting the Agent.
3. **Before and after executing any hook package** when `hooks_policy` is `"read_only_verified"` (catching any side-channel mutation before the next turn).
4. **On demand via CLI/API** (`verify`) for continuous compliance checks and fleet health probes.

### Four-layer enforcement contract

#### Layer 1: Control plane and privilege isolation

- **Independent administrator-in-person authorization for `freeze`, `unfreeze`, and emergency unfreeze**: The existing plugin-settings check (`library/auth/src/require-human.ts`) only refuses raw Bearer `api-token` calls (`sessionVia === "token"`) and **cannot independently prove that the caller is a human operator**, because a process holding the local API token (`PENGUIN_API_TOKEN`) can exchange it for a Remote cookie session (`POST /api/remote/session`), mint a login (`penguin auth token`), or reset a password and sign in. Therefore, **`freeze`, `unfreeze`, and emergency/recovery unfreeze** (clearing a missing-seal or corrupted-seal freeze commitment) MUST require **administrator-in-person authorization independent of the local API token**:
  - Any request authenticated solely with the local `api-token` **or any session/credential derived from or exchanged via the local `api-token`** (including Remote sessions from `POST /api/remote/session`, token-minted logins from `penguin auth token`, or sessions created after a token-driven password reset) MUST be rejected with **`403` `human_required`** without modifying the seal, registry, or freeze state.
  - Authorization MUST prove administrator-in-person provenance outside the local token's authority domain — for example, a direct interactive human administrator session authenticated with a non-token-mintable / non-token-resettable factor (such as interactive password/Passkey/TOTP re-verification) or a privileged out-of-band OS-administrator control channel — before executing `freeze`, `unfreeze`, or emergency unfreeze.
- **Agent State mutation routes** — editing `AGENTS.md` or `system_config.yaml`, installing/removing skills, editing memory topics or `MEMORY.md`, installing/editing hooks, creating/editing/deleting schedules, attaching/removing workbenches, or importing state into the Agent — check the freeze state first and reject writes with **`423 Locked`** and machine-readable code `evolution_frozen`.
- **Unfreeze and emergency-unfreeze auditing and commitment clearing**: unfreezing (including emergency recovery when `evolution_freeze.json` is missing or corrupted) writes an `unfreeze` record (timestamp, verified human administrator actor, mandatory reason, recovery flag when applicable, previous `surface_root_digest`) to `evolution_freeze_audit.jsonl`, removes `evolution_freeze.json` if present, and only then atomically clears `<agent_id>` from `<projectDir>/evolution_freeze_registry.json`.

**Acceptance expectations (Layer 1 authorization):**

1. Calling `freeze`, `unfreeze`, or emergency unfreeze with `PENGUIN_API_TOKEN` directly returns **`403` `human_required`**; `<agentDir>/evolution_freeze.json` and `<projectDir>/evolution_freeze_registry.json` remain unchanged.
2. Exchanging the local API token for a derived session (e.g., `POST /api/remote/session` or `penguin auth token`) and invoking `freeze`, `unfreeze`, or emergency unfreeze likewise returns **`403` `human_required`**; neither the seal nor the registry changes.
3. Invoking `freeze`, `unfreeze`, or emergency unfreeze with independent administrator-in-person authorization (not derivable from the local API token) and a non-empty reason succeeds and records the verified administrator identity in `evolution_freeze_audit.jsonl`.

- **Freeze cutover for in-flight Tasks, idle Sessions, and background processes**: because `SessionManager.invalidateAgentRuntimes` (`library/platform/src/session-manager.ts`) lets already-running Tasks finish under the permissions they started with and idle Sessions may retain background processes or terminals, executing `freeze` MUST follow a four-step quiesce-before-seal cutover:
  1. **Pause new admissions**: atomically place the target Agent into a `freezing` barrier that rejects new Session creation, new Task submissions on existing Sessions, scheduled task dispatches, and Agent State writes with `423 Locked` (`evolution_freezing`).
  2. **Quiesce running Tasks and reap background processes**: wait for any in-flight Tasks on that Agent to finish within a bounded grace timeout (or cancel/abort them immediately when the administrator specifies force-cutover; if active Tasks do not drain within the grace period and force-cutover is not requested, `freeze` fails cleanly and lifts the `freezing` barrier without writing a seal). Terminate and reap all surviving background processes, subagent child runs, and persistent terminals attached to both active and idle pre-freeze Sessions of that Agent, and evict all cached in-memory mutable `Agent`/`Session` runtimes (`invalidateAgentRuntimes` plus immediate disposal of idle runtime entries) so no pre-freeze handle can later accept a turn under mutable permissions.
  3. **Seal and commit**: only after zero mutable Tasks and zero pre-freeze background processes remain does the control plane compute `surface_root_digest`, atomically write `evolution_freeze.json`, append the `freeze` audit record, and commit `<projectDir>/evolution_freeze_registry.json`.
  4. **Resume service under frozen permissions**: once the seal and registry commit succeed, lift the `freezing` barrier; subsequent new Sessions and resumed existing Sessions re-open cleanly through the frozen verification checkpoint (enforcing PRFC-0009 sandbox confinement, control-credential isolation, refreshed read-only system prompt, and ToolFs freeze guards) while preserving prior conversation history from Trace files.

#### Layer 2: Context-open read-only shaping

When a verified frozen Agent opens a model context:

- **Worktree memory auto-merge is skipped**: opening a Session in a Git worktree must not write merged memory entries back into `agent_state/memory/` while frozen.
- **Memory prompt shaping**: if `memory_mode` is `"read_only"`, existing `MEMORY.md` indexes remain readable in context, while instructions directing the model to create, update, or reorganize memory files and topic scripts are suppressed and replaced with a concise read-only notice. If `memory_mode` is `"disabled"`, memory blocks are omitted completely.
- **Schedule and skill rosters** remain inspectable as read-only metadata so the Agent knows its approved capabilities without attempting to edit them.

#### Layer 3: Core pre-IO runtime guards (File tools, Hooks, Subagents, RSI toolkits)

- **File-tool `FsPort` guard**: the Session's `ToolFs` is wrapped in a fail-closed freeze guard that intercepts every write operation (`mkdir`, `writeFileAtomic`). Before delegating to the underlying port, it resolves both the lexical normalized path and the real target along any existing ancestor and leaf symlink chain. If the target or any intermediate symlink resolves inside `agent_state/`, `evolution_freeze.json`, `evolution_freeze_audit.jsonl`, or `<projectDir>/evolution_freeze_registry.json`, the guard throws `EvolutionFreezeWriteDeniedError` before touching the disk.
- **Subagent inheritance**: child Sessions spawned via `run_subagent` from a frozen parent Agent inherit frozen confinement; a subagent cannot downgrade to mutable or unconfined mode, and spawning a different mutable Agent from a frozen Agent is disallowed unless explicitly permitted by host policy.
- **Hook execution**: under the default `hooks_policy: "disabled"`, no hook scripts from `agent_state/hooks/` execute while frozen. Under `"read_only_verified"`, hooks run under the same frozen sandbox policy and trigger a post-hook seal verification before returning control to the Session.
- **RSI toolkit gate ([PRFC-0019](./PRFC-0019-rsi-toolkits.md))**: optimization toolkits inspect freeze status at job start and before committing any artifact; targeting a frozen Agent fails immediately with `EvolutionFreezeWriteDeniedError`, directing operators to optimize a staging clone instead.

#### Layer 4: Mandatory OS sandbox confinement and control-credential isolation ([PRFC-0009](./PRFC-0009-sandbox.md))

Core pre-IO guards protect `write_file` and `edit_file`, but `exec_command` and stdio MCP servers run arbitrary subprocesses that bypass JavaScript ports. Moreover, as [PRFC-0009](./PRFC-0009-sandbox.md) specifies, read-only (`ro`) confinement **only restricts writes and still allows reading `<root>/api-token`, `<root>/web.db`, and `~/.penguin/data`** unless explicitly masked. Therefore, **both OS write confinement and unreadable control credentials (or equivalent isolation) are mandatory preconditions for starting and resuming a frozen Agent Session**:

- Starting or resuming a Session on a frozen Agent requires both (a) an active OS sandbox backend whose effective policy is `workspace-write` or `read-only` (never `danger-full-access`), and (b) **guaranteed unreadability (or equivalent isolation) of host control credentials** (`<root>/api-token`, `<root>/web.db`, auth/session stores, and `PENGUIN_API_TOKEN`):
  - **Environment isolation**: frozen tool, command, and stdio MCP subprocesses MUST NOT inherit `PENGUIN_API_TOKEN` or any administrator/control-plane credential in their environment.
  - **Filesystem / OS isolation**: the active backend MUST support and enforce `mask-paths` (such as `sandbox-bwrap` on Linux, `sandbox-seatbelt` on macOS, or `sandbox-wsl` on Windows) over `<root>/api-token`, `<root>/web.db`, and host control-credential paths — **or** the host MUST enforce equivalent OS-level isolation (Tier 2 separate OS UID / container / mount namespace where control credentials are absent or mode `0600` owned by an unreachable control-plane UID).
  - **Fail-closed refusal when not guaranteed**: if sandboxing is disabled, no backend is available, or the selected backend cannot guarantee control-credential unreadability (for example, `sandbox-dsh`, which does not support `mask-paths` under [PRFC-0009](./PRFC-0009-sandbox.md)) and no equivalent OS/namespace credential isolation is attested, **both Session start and Session resume MUST fail closed with `EvolutionFreezeUnconfinedSessionError`** and append an `unconfined_refused` audit event.
- The sandbox policy keeps `<agentDir>/agent_state`, `<agentDir>/runtime_cache`, `<agentDir>/evolution_freeze.json`, `<agentDir>/evolution_freeze_audit.jsonl`, `<projectDir>/evolution_freeze_registry.json`, and `<projectDir>/.project_config.toml` non-writable to confined commands and `fs-worker`, while permitting writes to `scratchpad/`, `traces/`, `app/` (non-executable workbench operational data/state only — never loaded as host-executed code), and the task Workspace.
- Command-policy defaults for frozen Agents do not permit privilege escalation, sandbox opt-out flags, or credential-mask relaxation.

**Acceptance expectations (Layer 4 control-credential isolation):**

1. On a host with a `mask-paths`-capable backend (`sandbox-bwrap`, `sandbox-seatbelt`, or `sandbox-wsl`) — or attested Tier 2 separate-UID/namespace isolation — starting and resuming a frozen Agent Session succeeds; inside the frozen subprocess, `PENGUIN_API_TOKEN` is unset and attempting to read `<root>/api-token` or `<root>/web.db` fails (masked/inaccessible).
2. On a host where only a non-masking backend is available (e.g., `sandbox-dsh`) without equivalent OS credential isolation, or where control credentials remain readable to the frozen process, both starting a new Session and resuming an existing Session fail closed with `EvolutionFreezeUnconfinedSessionError`, record `unconfined_refused` in `evolution_freeze_audit.jsonl`, and execute no model turn or subprocess.

### Audit log format

`<agentDir>/evolution_freeze_audit.jsonl` is an append-only JSON Lines log outside `agent_state/`. Each line records:

- `timestamp`: ISO-8601 UTC timestamp
- `event`: `"freeze"` | `"unfreeze"` | `"verify_ok"` | `"verify_failed"` | `"write_denied"` | `"unconfined_refused"`
- `project_id`, `agent_id`
- `actor`: human subject ID on control-plane actions, or `"runtime"` on automated checks
- `surface_root_digest`: sealed digest (when available)
- `detail`: structured summary (reason on freeze/unfreeze, drifted relative paths on `verify_failed`, denied path and tool name on `write_denied` — never file contents or secrets)

## Invariants
[invariants]: #invariants

### Fail-closed seal verification

> Every model context open on a frozen Agent verifies the canonical Freeze Seal before loading the Frozen State Surface, and any missing, malformed, or drifted seal refuses execution rather than falling back to mutable mode.

Because an Agent reloads its state directory on every Session start, compaction rotation, and closed-context resume, checking only at server boot would miss mid-run or between-Session tampering. Failing closed with distinct named errors guarantees that corruption or unauthorized modification can never silently convert a locked production Agent back into a mutable one.

### No self-unfreeze or token-driven transition

> Neither a running Agent, its subagents, its hooks, its RSI toolkits, a local API token, nor any session derived from that token can freeze, unfreeze, emergency-unfreeze, or alter the Freeze Seal or registry.

Allowing a local API token or any session exchanged from it (such as a Remote session minted via `POST /api/remote/session`, which passes `requireHuman` alone) to trigger `freeze`, `unfreeze`, or emergency unfreeze would reduce the lock to a soft guardrail that prompt injection or subprocess compromise could defeat. Requiring administrator-in-person authorization independent of the local API token (`403 human_required` otherwise) anchors all freeze lifecycle transitions outside the Agent's privilege domain, and Tier 2 OS isolation strengthens that same boundary against local OS users.

### No unconfined or credential-exposed fallback under freeze

> A frozen Agent never starts or resumes a Session without both active [PRFC-0009](./PRFC-0009-sandbox.md) OS write confinement and guaranteed unreadability (or equivalent isolation) of host control credentials.

File-tool guards alone cannot stop a shell subprocess or a stdio MCP server from writing directly to the Frozen State Surface or the Freeze Seal, and read-only (`ro`) mounts alone still permit reading `<root>/api-token` and `<root>/web.db`. Refusing Session start and resume whenever either OS write confinement or control-credential isolation cannot be guaranteed (such as on `sandbox-dsh` without equivalent OS separation) preserves the boundary honestly instead of offering false compliance assurance.

### Writable ephemera separation

> Freezing an Agent locks the Frozen State Surface and its Freeze Seal while leaving Writable Runtime Ephemera and sandbox-permitted task Workspaces writable.

Production Agents still must execute tasks, write audit traces, use compaction scratchpads, and store workbench operational data. Keeping the freeze boundary strictly aligned with the Frozen State Surface prevents operational breakage and eliminates the temptation for operators to disable freeze just to keep workbenches or traces functioning.

## Drawbacks
[drawbacks]: #drawbacks

- **Context-open hashing latency**: verifying every file under `agent_state/` via SHA-256 on each model context open adds filesystem I/O. For typical Agent states (tens to hundreds of small Markdown, YAML, and script files), this takes a few milliseconds, but Agents carrying large binary assets inside `agent_state/skills/` or `agent_state/workbenches/` will pay proportional read time unless large disposable artifacts stay in `app/cache/`.
- **Stricter host prerequisites**: because frozen Agents refuse both unconfined execution and readable control credentials, hosts that lack a `mask-paths`-capable [PRFC-0009](./PRFC-0009-sandbox.md) backend (for example, Windows setups restricted to `sandbox-dsh` without WSL2) must enable a masking-capable backend or deploy Tier 2 OS/namespace credential isolation before running frozen Agents.
- **Credential rotation friction under strict vault sealing**: sealing `.vault.toml` by default means rotating an Agent-level API key requires either unfreezing/re-freezing or opting into `allow_vault_updates: true` in the freeze policy.
- **Operational discipline for continuous improvement**: teams accustomed to live memory accumulation must shift to an offline cycle (collect traces -> evolve in staging -> evaluate -> re-freeze and promote).

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

### Seal outside `agent_state/` rather than inside `system_config.yaml`

Storing a `frozen: true` flag inside `agent_state/system_config.yaml` creates a circular hash dependency (hashing the directory that contains its own seal) and lets an out-of-band writer who edits `system_config.yaml` simply flip `frozen: false` at the same time. Placing `evolution_freeze.json` beside `agent_state/` keeps the canonical directory manifest completely self-contained and lets Tier 2 deployments mount or chown the seal independently.

### Full manifest verification vs. OS read-only permissions alone (`chmod a-w`)

Using `chmod -R a-w` on `agent_state/` without a Freeze Seal fails under Tier 1 when the server and tools run under the same OS UID (the owner can still `chmod u+w`), provides no cross-platform consistency on Windows, and leaves no cryptographic proof of *which* approved snapshot is running. Combining OS sandbox confinement with a canonical SHA-256 Freeze Seal works uniformly across Linux, macOS, and Windows and gives compliance teams a single verifiable `surface_root_digest`.

### Disabling Memory entirely vs. read-only Memory mode

Many enterprise Agents rely on curated institutional knowledge accumulated in `MEMORY.md` during pre-deployment training. Offering `memory_mode: "read_only"` as the default preserves that trained knowledge while blocking post-deployment poisoning, and offering `"disabled"` satisfies strict stateless compliance profiles.

### Rejecting symlinks inside `agent_state/` vs. hashing symlink targets

Following symlinks during sealing would bind the digest to external files whose paths could change or be modified through other directories outside `agent_state/`. Rejecting symlinks inside a frozen `agent_state/` keeps the sealed boundary self-contained and eliminates an entire class of TOCTOU and path-aliasing attacks.

## Prior art
[prior-art]: #prior-art

- **Container image digests and read-only root filesystems (`--read-only` + `tmpfs`/volume mounts)**: production workloads separate an immutable digest-pinned image from explicitly mounted writable runtime paths, rather than trying to blacklist individual mutations inside a mutable root.
- **Linux dm-verity and OCI/cosign attestation**: verify cryptographic integrity of immutable trees before execution and fail closed on block or manifest mismatch, with optional detached KMS/HSM signatures.
- **PenguinHarness [PRFC-0009](./PRFC-0009-sandbox.md) and [PRFC-0023](./PRFC-0023-harness-meta.md)**: supply the OS confinement primitive (`workspace-write` keeping `agent_state/` read-only, `fs-worker` porting file tools into the sandbox) and the repo's convention of distinct fail-closed named errors for missing vs. malformed metadata.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **Two-person approval ("four-eyes" unfreeze)**: should enterprise deployments configure an optional approval hook requiring a second signed-in administrator to countersign an `unfreeze` transition, or leave multi-party approval to external deployment pipelines?
- **Project-level command policy and model routing freeze**: `projectDir/.project_config.toml` holds `command_policy` and model endpoints shared across Agents in a Project. Should a future seal schema version optionally pin a digest of the Agent's referenced model entry and `command_policy` snapshot, or keep Project-level governance as a separate lock?
- **Read-only hook allowlist UX**: when an enterprise wants an observability or DLP `pre_tool_use` hook to remain active under `hooks_policy: "read_only_verified"`, what manifest declaration should distinguish read-only compliance hooks from self-evolving reflection hooks?

## Future possibilities
[future-possibilities]: #future-possibilities

- **Detached KMS / Sigstore verification**: verifying `evolution_freeze.json` signatures against an enterprise public key pinned via environment or host policy so even a compromised server UID cannot forge a re-seal.
- **Fleet compliance dashboard and drift alerts**: surfacing each Agent's freeze state, `surface_root_digest`, and recent `write_denied` / `verify_failed` audit events in the Web App and CLI status output.
- **Automated promote-from-staging pipeline**: a first-class CLI/server workflow that runs a benchmark gate on a staging Agent, cuts a snapshot in `agent_state.git`, atomically promotes the verified tree to a production Agent, and seals it in one auditable step.

## Changes

### v1.0.0

Initial RFC defining PenguinHarness's seven post-deployment security and self-modification surfaces, the Frozen State Surface vs. Writable Runtime Ephemera boundary, the canonical `evolution_freeze.json` Freeze Seal and audit log, the four-layer fail-closed enforcement contract, and the Tier 1 vs. Tier 2 trust model.
