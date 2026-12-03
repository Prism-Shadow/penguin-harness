# PRFC-0040 Model Thinking Capabilities

[中文版](PRFC-0040-model-thinking-capabilities.zh.md)

- Feature Name: `model-thinking-capabilities`
- Start Date: 2026-11-30
- Category: Harness / Agent

## Summary
[summary]: #summary

This RFC binds selectable thinking levels to per-model and per-protocol capabilities instead of showing one fixed five-level menu on every model.

Built-in catalog presets and `.project_config.toml` `[[models]]` entries declare which thinking levels a model accepts, including `"none"` where extended thinking can be turned off.

When an uncataloged model omits that list, generic/proxy protocol clients and official vendor clients routed to a custom `base_url` default conservatively to `[]` (opt-in) rather than guessing reasoning support on arbitrary third-party relays, while matched `openai-chat-vllm-adapter` templates and official vendor clients on canonical official endpoints inherit their respective baselines.

When a model's effective thinking capability has no positive reasoning tiers (including `[]`), the harness omits `UniConfig.thinking_summary` on the wire (and when effective capability is `[]`, omits both `UniConfig.thinking_level` and `UniConfig.thinking_summary`).

When no thinking level is pinned on the Session, Agent, or Project `[default_chat]`, the resolved level stays unset (`undefined`), omitting `UniConfig.thinking_level` so no synthetic effort tier is injected; if a configured or opted-in endpoint still rejects a thinking parameter with HTTP 400 or 422, the harness adds no thinking-specific retry and surfaces the upstream error verbatim.

The core engine stays vendor-neutral in thinking dispatch, and AMSP adds no new record type, payload field, or enum value.

## Motivation
[motivation]: #motivation

### One fixed level list breaks across gateways and models

Today the Web App and CLI offer `low`, `medium`, `high`, `xhigh`, and `max` on every model.

Neither the built-in model catalog nor `.project_config.toml` records whether a model supports reasoning control or which effort tiers it accepts.

This causes five issues in daily use:

First, protocols whose MMSP client currently ignores `thinking_level` on the wire (such as generic Chat Completions outside Mistral today) still display all five levels.

Changing that picker sends nothing on the wire, yet still opens a modal advising the user to run `/compact`.

Second, OpenAI Responses gateways and third-party relays such as OpenRouter, ModelScope, and custom `ant-messages` or `base_url` proxies forward `reasoning.effort` or `thinking` parameters verbatim without vendor-side clamping.

Selecting `xhigh` or `max` on a model that only accepts `low`, `medium`, and `high` fails with HTTP 400, and non-reasoning models or strict relays fail with HTTP 400 or 422 when any thinking parameter (`thinking_level` or `thinking_summary`) is transmitted on the wire.

Third, `"none"` is hidden in the Web picker and CLI `/thinking`, and the Agent runtime settings form cannot clear a saved level back to unset.

Hybrid models whose protocol adapters support disabling or minimizing extended thinking (such as Claude, Gemini Flash, GPT-5, GPT-6, and Qwen3) cannot expose `"none"` for faster turns, and vLLM Qwen3 chat templates require `"none"` to send `{ enable_thinking: false }`.

Fourth, picking a thinking level in the Web draft composer rewrites `model.thinking_level` in the Agent's `system_config.yaml`, and falling back to a hardcoded `"medium"` when unconfigured forces models with sparser ladders (such as `["low", "high", "max"]` on `DeepSeek-V4.1`, `GLM-5.3`, or `Kimi-K3`) away from their default behavior or down to `"low"` if clamped downward.

Finally, changing model or thinking settings on a fresh zero-turn Session warns about compaction when no cached history exists yet.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Core concepts

- **Thinking capability**: the canonically ordered subset of thinking levels (`none`, `low`, `medium`, `high`, `xhigh`, `max`) that a model entry exposes as distinct selectable options on its routed protocol client.

- **Thinking off support**: the presence of `"none"` inside a model's thinking capability, indicating that the model and its routed protocol client support disabling (or setting minimal) extended thinking rather than clamping `"none"` back to a positive effort tier.

- **No configurable thinking (`[]`)**: an empty thinking capability, covering non-reasoning models, uncataloged generic/relay routes prior to opt-in, and always-reasoning routes that expose no effort parameter. When effective thinking capability is `[]`, the harness omits both `UniConfig.thinking_level` and `UniConfig.thinking_summary` on the wire.

- **Unset vs `"none"`**: on a model exposing positive reasoning tiers, leaving `thinking_level` unset (`undefined`) omits `UniConfig.thinking_level` while keeping `UniConfig.thinking_summary` eligible for thought-summary streaming, whereas `"none"` sends `ThinkingLevel.NONE` (and omits `UniConfig.thinking_summary`) to turn extended thinking off on routes that support it.

### What users see in the Web App and CLI

On a hybrid model with thinking off support, the composer picker offers `none` beside its supported effort tiers.

On a Responses gateway catalog model limited to `low`, `medium`, and `high`, `xhigh` and `max` do not appear.

On a model whose effective thinking capability is `[]` (such as a cataloged non-reasoning model, an uncataloged generic/relay model before opt-in, or a protocol route whose client transmits no thinking parameter), the composer hides or disables tier selection and explains plainly that the selected model does not expose configurable thinking levels; owners can opt in to supported tiers in model settings.

In the Web draft composer, picking a level applies only to the current draft and the Session created from it, without rewriting the Agent's saved `system_config.yaml`.

In Agent settings, users can clear `model.thinking_level` back to unset so new chats follow `[default_chat]` or leave `thinking_level` unset on the wire.

In the CLI, `/thinking` lists the active model's supported levels and rejects unsupported levels with valid options listed.

If a configured or opted-in endpoint still rejects a thinking parameter at runtime with HTTP 400 or 422, the harness adds no thinking-specific retry and surfaces the upstream error verbatim; users resolve endpoint incompatibility explicitly by editing `thinking_levels` (for example, setting `[]` or removing unsupported tiers) in model settings.

### Unset defaults, switching models, and spawning subagents

When neither the Session, the Agent's `system_config.yaml`, nor Project `[default_chat]` sets a thinking level, the Session leaves `thinking_level` unset (`undefined`) and omits `UniConfig.thinking_level` instead of injecting a synthetic `"medium"` tier.

When an explicit configured or inherited preference exists (resolved once from `Session pin -> Agent config -> Project [default_chat]`, a draft or in-session model switch, or a `run_subagent` call), that winning preference may not appear verbatim in the target model's capability list.

For configured defaults, switches, and subagents, the harness clamps positive tiers to the nearest supported positive tier, breaking ties upward (so `"medium"` maps to `"high"` on `["low", "high", "max"]`).

When clamping yields `undefined` (for example, when the target capability is `[]`, or `"none"` is requested on a model without `"none"`): during single-pass request resolution on the active model or a `run_subagent` spawn, the request omits `UniConfig.thinking_level` without falling back to a lower-precedence config tier (and omits `UniConfig.thinking_summary` as well when the target exposes no positive reasoning tiers); during a draft or in-session model switch, the incompatible pin clears back to unpinned default inheritance on the target model.

If a caller explicitly pins an unsupported level via `PATCH /api/sessions/:sessionId`, `POST /api/projects/:projectId/agents/:agentId/sessions`, or CLI `/thinking`, the boundary rejects the request with HTTP 400 (or an immediate CLI validation error).

### Compaction prompts only appear when cached history is at risk

Prefix-cache invalidation only matters when the open main-session context already holds prior model requests or retained turns whose cached prefix would diverge on the next request.

On a zero-turn Session with no prior main-session request, changing `thinking_level` applies immediately without showing a compaction warning.

The same applies right after a completed compaction or closing model switch before any request runs in the new context, or when the effective clamped level does not change.

Models with empty thinking capability (`[]`) never trigger a thinking-switch compaction prompt.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Capability representation across catalog, Project config, and API

#### Built-in catalog and protocol baselines

Each built-in model catalog preset declares an explicit `thinkingLevels` subset in canonical order (`none`, `low`, `medium`, `high`, `xhigh`, `max`), listing only levels that produce distinct wire behavior on that preset's routed client, so known models keep full support without guessing on arbitrary relays.

Alongside catalog presets, the model layer defines two client-level properties derived from the execution host's effective MMSP client type and effective endpoint (resolved across the model row, its `[providers.<id>]` group, any Session `baseUrl` override, and host environment overrides such as `CLIENT_TYPE` or vendor `*_BASE_URL` variables):

1. **Client wire ceiling**: the tiers the routed MMSP client can actually transmit on the wire for that model modality. Non-chat clients (image, embedding, speech, transcription, web-tool), non-chat modalities served by official clients (such as TTS or embeddings on `google-official`), and plain Chat Completions clients whose MMSP adapter currently ignores `thinking_level` have an empty ceiling (`[]`). Any stored `thinking_levels` is intersected with this ceiling so a row can never advertise a dead tier that the adapter drops on the wire.

2. **Conservative protocol baseline** (applied in strict precedence order only when a model row omits `thinking_levels`):

   - **Matched `openai-chat-vllm-adapter` template**: resolves capabilities from the adapter's matched chat-template profile (for example, `["none", "medium"]` on boolean-only `enable_thinking` templates or discrete supported tiers on `reasoning_effort` templates), regardless of the self-hosted `base_url`; unmatched custom model IDs fall through to `[]` (opt-in).

   - **Official vendor clients on canonical default endpoints** (`openai-official`, `anthropic-official`, `google-official`, `zai-official`, `moonshot-official`, `deepseek-official`, `minimax-official`): when the resolved effective endpoint is the vendor's canonical official endpoint (no custom `base_url` or environment endpoint override, or an explicit URL matching the vendor's canonical default), chat models inherit that client's safe baseline effort tiers (`["low", "medium", "high"]` where the client supports graded effort, or the client's exact representable subset when narrower, never assuming `"xhigh"` or `"max"` unless explicitly declared); non-chat modalities resolve to `[]`. When routed to any custom `base_url` or proxy endpoint, uncataloged rows default to `[]` (opt-in).

   - **Generic / proxy protocol clients and all remaining routes** (`openai-chat`, `openai-responses`, `ant-messages`, `google-genai`, `mmsp`, all non-chat clients, and unmatched `openai-chat-vllm-adapter` model IDs): default to `[]` (opt-in) when a model row omits `thinking_levels`. Built-in catalog presets routed through these clients declare their exact `thinkingLevels` explicitly so known models keep full support without guessing on unknown relays.

Because wire ceilings and protocol baselines live in one place in the model layer, updating a vendor client's wire support requires no changes to `.project_config.toml` schema or core execution, while arbitrary third-party relays stay opt-in.

Built-in catalog rows declare explicit `thinkingLevels` for every preset (setting `[]` for non-reasoning or non-configurable models, omitting `"none"` on mandatory-reasoning models or models whose adapter clamps `"none"` back to a positive tier, listing exact sparse ladders such as `["low", "high", "max"]`, and including `"xhigh"` or `"max"` only where supported).

#### Project configuration

Each `[[models]]` entry in `.project_config.toml` gains an optional `thinking_levels` list of canonical thinking level names (deduplicated and normalized to canonical order on read and write).

Project seeding writes explicit catalog `thinking_levels` declarations when creating a new Project, adding catalog models, or restoring model defaults, without materializing derived protocol baselines onto disk for custom rows.

For custom or pre-existing `[[models]]` entries, `thinking_levels` remains optional on disk:

- When `thinking_levels` is present on a `[[models]]` row, that stored declaration is authoritative (bounded by the routed client's wire ceiling), including `[]`.

- When `thinking_levels` is omitted on a row, the host layer derives effective capabilities from the conservative protocol baseline above (matched vLLM template, else vendor baseline on canonical official endpoints, else `[]` on generic/proxy clients and custom `base_url` relays) without rewriting `.project_config.toml` unprompted.

- Partial model edits (such as updating credentials, pricing, or a provider group's `base_url`) preserve any stored `thinking_levels` intact rather than rewriting them silently; model settings distinguish **setting** `thinking_levels` explicitly (including `[]`), **resetting to catalog preset defaults** (when a matching preset exists), and **clearing to protocol baseline inheritance** (omitting `thinking_levels` on disk so it resolves via the protocol baseline rather than resurrecting catalog tiers).

#### Vendor-neutral core boundary

For thinking resolution and dispatch, the core engine imports no model catalog tables and inspects no model IDs, provider IDs, or gateway hostnames or `base_url` values.

Core assembly reads `thinking_levels` from the active model's Project config entry, falling back to the host-supplied protocol baseline when omitted on disk, and intersects with the host-supplied client wire ceiling.

All clamping and wire omission inside the core engine operate solely on that resolved capability array.

#### Server HTTP model metadata

Model metadata returned by the server HTTP API exposes two resolved fields on each model entry:

- `thinkingLevels`: the effective canonically ordered list of selectable thinking levels for this model.

- `supportsThinkingOff`: `true` if and only if `"none"` is present in `thinkingLevels`.

Model settings payloads also expose optional `configuredThinkingLevels` so settings forms can distinguish an explicit `thinking_levels` array stored on the row from an inherited baseline.

### Empty capability, unset, and explicit `"none"` semantics

The harness distinguishes empty capability (`[]`), omitting `thinking_level`, and setting `"none"` across configuration, runtime state, and MMSP `UniConfig` translation:

- **Empty capability (`[]`)**: the active model's effective `thinkingLevels` is `[]`.

  The LLM request builder omits both `UniConfig.thinking_level` and `UniConfig.thinking_summary` (all `UniConfig` thinking fields controlled by the harness) so non-reasoning models and strict third-party relays (such as `ant-messages`, which turns a summary-only request into adaptive thinking) never receive synthetic thinking blocks or reasoning parameters from the harness. Provider-internal wire fields that an official MMSP client always emits independently of `UniConfig` remain outside this contract.

- **Unset (`undefined`)**: neither the Session, the Agent's `system_config.yaml`, nor Project `[default_chat]` specifies a level, or clamping the winning preference against `thinkingLevels` yields `undefined`.

  The LLM request builder omits `UniConfig.thinking_level` (avoiding any synthetic `"medium"` effort fallback), and sets `UniConfig.thinking_summary = true` only when `thinkingLevels` includes at least one positive reasoning tier (or when `supported` is `undefined` on a metadata-free direct Core SDK call). If `thinkingLevels` contains no positive tiers (such as `[]` or `["none"]`), `UniConfig.thinking_summary` is omitted as well so summary-only requests cannot inadvertently activate thinking on adapters such as `ant-messages`.

- **Explicit `"none"`**: the resolved level is `"none"` on a model where `supportsThinkingOff` is `true`.

  The LLM request builder maps `"none"` to `ThinkingLevel.NONE` in MMSP `UniConfig` and omits `UniConfig.thinking_summary`, so the adapter disables or minimizes extended thinking on the wire (for example, Anthropic `disabled`, Gemini `MINIMAL`, OpenAI Responses `effort: "none"`, or vLLM `{ enable_thinking: false }`).

Clearing the thinking setting in the Agent runtime form sends `config.model.thinkingLevel: null` to `PUT /api/projects/:projectId/agents/:agentId/config`, which removes `thinking_level` from `system_config.yaml`; omitting `config.model.thinkingLevel` in a partial update keeps the stored value unchanged.

New Agents are seeded without `model.thinking_level`, and running **Update kernel** clears unedited legacy `runtime` tabs that still match a recorded default seed while preserving hand-edited Agent configs.

Project `[default_chat].thinking_level` and the `run_subagent` tool's optional thinking parameter also accept `"none"` alongside positive tiers; `run_subagent` keeps the full static `ThinkingLevelName` enum in its schema across the context so model or pin changes never mutate the cached tool prefix (existing Agents adopt the widened tool schema through **Update kernel** on unedited `tools` tabs).

Project-backed auxiliary requests and probes (such as model connection tests, vision probes using saved or draft connection settings, title generation, and vision description) resolve and clamp their requested level through the invoked model's effective `thinkingLevels` (omitting both `thinking_level` and `thinking_summary` when `[]`) instead of bypassing capability resolution as metadata-free SDK calls.

### AMSP record stability

Persisted Trace files, internal Session records, and the `/api/amsp/v1` event stream keep a closed record vocabulary unless a fact cannot be represented otherwise.

Allowing `"none"` across configuration and session parameters touches only configuration and HTTP API schemas; Trace records and [AMSP events](./PRFC-0018-amsp.md#amsp) gain zero new record types, payload fields, or enum values:

- Trace and internal Session `ThinkingLevelName` already includes `"none"`, and `request_begin.thinking_level` is already optional.

- Before each LLM attempt (including retries and compaction requests), `request_begin` records the normalized `ThinkingLevelName` handed to MMSP in `UniConfig.thinking_level` (including `"none"`), and omits `thinking_level` whenever `UniConfig.thinking_level` is omitted; absent remains "unset or pre-field historical record" for readers, and `/api/amsp/v1` event mappings remain unchanged.

- Model capability lists, Session pins, and Agent defaults add no dedicated Trace or AMSP fields (`run_subagent` arguments continue to travel inside ordinary `tool_call` records as usual).

### Deterministic clamping vs explicit HTTP `400` validation

#### Clamping rule for configured and inherited levels

Given a single winning `requested` preference (`ThinkingLevelName | undefined`) and the target model's `supported` capability list (`readonly ThinkingLevelName[] | undefined`), clamping resolves as follows:

- If `supported` is `undefined` (for example, a direct Core SDK call constructed without capability metadata), return `requested` unchanged and keep existing `UniConfig.thinking_summary` behavior unaffected.

- If `requested` is `undefined` or `supported` is empty (`[]`), return `undefined` so `thinking_level` stays off `UniConfig`.

- **When `requested === "none"`**: return `"none"` if `"none"` is in `supported`; otherwise return `undefined` rather than forcing a positive thinking tier.

- **When `requested` is a positive tier** (`low`, `medium`, `high`, `xhigh`, `max`): inspect only the positive tiers in `supported` along their canonical ordinal positions (`low` = 0, `medium` = 1, `high` = 2, `xhigh` = 3, `max` = 4):

  - If `requested` is in `supported`, return `requested`.

  - Otherwise, return the positive tier in `supported` with the smallest ordinal distance `|index(candidate) - index(requested)|`, breaking ties toward the higher tier (for example, `"medium"` on `["low", "high", "max"]` resolves to `"high"`, while `"xhigh"` on `["low", "medium", "high"]` resolves to `"high"`).

- **When `supported` contains no positive tiers** (such as `["none"]`), a positive `requested` tier returns `undefined` and never clamps to `"none"`.

#### Where clamping applies

- **Single-pass preference resolution**: For each main-turn and compaction request on a managed Session (including retries and resumed Sessions whose stored pin may predate a capability edit; auxiliary requests and probes clamp their own explicit requested level as defined above), the harness selects at most one configured preference from `Session pin -> Agent model.thinking_level -> Project [default_chat].thinking_level` (unless the Session is in explicit-suppression state, in which case no lower-precedence fallback is consulted) and clamps that single preference once against the active model's `thinkingLevels`.

  That single authoritative result is passed directly to both `request_begin` and the LLM request builder with no secondary `defaultThinkingLevel` fallback inside the request builder; when clamping returns `undefined`, `UniConfig.thinking_level` is omitted directly without falling back to lower-precedence Agent or Project defaults, and when none of the three is set, the level remains `undefined`.

- **In-session model switch**: During `POST /api/sessions/:sessionId/switch-model`, any outgoing summarization request runs with the outgoing model and its existing effective thinking level so its cached prefix stays intact.

  Only when the switch commits to the target model does the Session clamp its existing non-null Session pin against the target model's `thinkingLevels`: if clamping returns a tier, the committed Session pin updates to that tier; if clamping yields `undefined`, the Session pin clears to unpinned inheritance on the target model (so subsequent requests follow the target model's Agent or Project default, clamped to the target model's `thinkingLevels`, or stay unset if unconfigured), and if the switch fails or aborts, the original model and pin remain unchanged.

- **Subagent spawning**: `run_subagent` resolves its explicit `thinking_level` argument (else the parent Session's active effective level) and clamps it against the child model's `thinkingLevels`; when clamping yields `undefined`, the spawn puts the child Session into an explicit-suppression pin state (distinct from ordinary unpinned inheritance in durable Session metadata outside AMSP) so the child suppresses its own Agent and Project fallback and omits `UniConfig.thinking_level` both immediately and across revival even if model capabilities later expand.

  Strings outside `ThinkingLevelName` still fail tool-argument validation.

- **Implicit CLI inheritance**: When the CLI launches a new Session that inherits a caller Session's thinking level without an explicit `--thinking` flag, that inherited preference is clamped against the target model's `thinkingLevels` (rather than treated as an invalid explicit pin); if clamping yields `undefined`, the new Session omits `thinkingLevel` and falls back to unpinned default inheritance on the target model.

#### Where explicit HTTP `400` applies

- **Session PATCH**: passing `thinkingLevel: null` to `PATCH /api/sessions/:sessionId` clears the Session pin (or suppression state) back to unpinned inheritance; passing a level outside the active model's `thinkingLevels` returns HTTP `400` `invalid_thinking_level` listing the supported levels.

- **Session creation**: passing an explicit `thinkingLevel` to `POST /api/projects/:projectId/agents/:agentId/sessions` outside the resolved model's `thinkingLevels` returns HTTP `400` `invalid_thinking_level` before creating the Session; omitting `thinkingLevel` leaves the newly created Session unpinned.

- **CLI flags and commands**: explicit `--thinking` flags (validated at Session creation before creating a new Session, or via `PATCH /api/sessions/:sessionId` when resuming or targeting an existing Session) and `/thinking` commands validate against the target model's `thinkingLevels` (while `/thinking default` or `/thinking unset` clears a Session pin) and fail fast with valid options listed when unsupported.

#### Upstream HTTP `400` and `422` rejections (fail-fast)

When a configured or opted-in endpoint still rejects a thinking parameter at runtime with HTTP `400` or `422`, the harness introduces no thinking-specific retry, parameter stripping, hidden probe request, or silent edit to `.project_config.toml`.

Existing unrelated rejection handlers (such as `image_rejected` or context-overflow handoff) remain unchanged without parsing provider error wording; otherwise the request fails fast and surfaces the upstream error verbatim.

Users resolve endpoint incompatibility explicitly by updating `thinking_levels` in model settings (for example, setting `[]` to omit `thinking_level` and `thinking_summary` on the wire, or removing unsupported tiers).

### Web composer, draft scoping, and zero-turn compaction guards

#### Draft composer scoping

In the Web draft composer, selecting a thinking level updates local draft state (including an option to return to the unpinned configured default) instead of writing to `PUT /api/projects/:projectId/agents/:agentId/config`.

If the user switches the draft model after choosing a draft level, that draft choice clamps to the new model's `thinkingLevels` (clearing back to unpinned inheritance on the new model if clamping yields `undefined`).

If the user has not chosen a draft level, the composer reflects the clamped Agent or Project `[default_chat]` default when configured, or the unset default state when neither is configured.

When the first message creates the Session, an explicit non-null draft choice is sent as the initial Session `thinkingLevel` pin; otherwise `thinkingLevel` is omitted.

#### Active-session picker and non-reasoning presentation

The active-session thinking picker renders the active model's `thinkingLevels` plus an explicit unpinned default option when a Session pin is set.

When `thinkingLevels` is empty (`[]`), the composer hides or disables tier selection with a plain explanation and never prompts for compaction; if a resumed Session still holds a stale pin after a capability edit to `[]`, the UI keeps an explicit action to clear that stale pin back to unpinned and applies it immediately without a compaction prompt.

#### Suppressing zero-turn compaction warnings

Both the Web App and CLI `/thinking` check whether the open main-session context holds prior requests or retained history whose prefix cache is affected:

- A fresh Session with zero main-session model requests has no upstream prefix cache or history to compact.

- A context immediately following a completed compaction or closing model switch with zero model requests in the new context likewise has no uncompacted turns (whereas an open context retaining pre-switch turns after a lossless switch still holds history).

In those zero-history cases — or when the effective clamped thinking level does not change — updating `thinking_level` applies immediately without opening a compaction modal or printing a `/compact` warning.

## Invariants
[invariants]: #invariants

### Core thinking dispatch stays vendor-neutral

> However model definitions or gateway protocols evolve, the core engine resolves and dispatches each managed request's thinking parameters solely from the resolved preference and declarative [thinking capability](./PRFC-0040-model-thinking-capabilities.md#guide-level-explanation), without inspecting model identifiers, provider names, or gateway hosts.

This property preserves the boundary between model knowledge and thinking execution.

Catalog presets and protocol baselines belong to the model catalog and Project configuration layer, while core thinking resolution sees only the resolved preference and the capability list on the resolved model entry (metadata-free direct Core SDK calls pass through without capability metadata).

Breaking this invariant would force every new model family or gateway reasoning quirk to patch core execution logic.

### Exposed thinking levels stay within model capability

> However a managed Session interacts with a model through interactive pickers, commands, or session pins, selectable options never exceed that model's [thinking capability](./PRFC-0040-model-thinking-capabilities.md#guide-level-explanation), configured or inherited preferences clamp into that set or omit `thinking_level` before reaching `UniConfig`, and models with empty capability (`[]`) omit both `UniConfig.thinking_level` and `UniConfig.thinking_summary`.

Offering tiers that the active model or protocol client rejects turns routine choices into HTTP 400 errors or silent no-ops, and sending `thinking_summary` on an empty-capability relay can synthesize unwanted thinking blocks.

Unconfigured Sessions omit `UniConfig.thinking_level`, empty-capability models omit both `UniConfig.thinking_level` and `UniConfig.thinking_summary`, explicit pins outside declared capability fail fast, and configured or inherited preferences clamp deterministically or omit the parameter when no compatible tier exists.

Breaking this invariant reintroduces silent wire no-ops, synthetic thinking blocks on non-reasoning relays, unintended effort downgrades, and avoidable gateway rejections.

### Thinking capability adds no AMSP record

> However [thinking capability](./PRFC-0040-model-thinking-capabilities.md#guide-level-explanation) and [thinking off support](./PRFC-0040-model-thinking-capabilities.md#guide-level-explanation) are configured or clamped, Trace records and the [AMSP event vocabulary](./PRFC-0018-amsp.md#amsp) gain no new record type, payload field, or enum value.

Every reader of Trace files and AMSP event streams depends on a stable message vocabulary.

`request_begin` in Trace and internal Session records already carries the normalized `thinking_level` handed to the LLM client and omits the field when unset, keeping capability metadata in configuration and HTTP API responses while leaving AMSP `ErrorCode` and event schemas completely untouched.

Breaking this invariant would burden every replay and stream consumer with configuration metadata outside the event log.

## Drawbacks
[drawbacks]: #drawbacks

Every built-in reasoning model addition or refresh in the catalog must verify supported thinking levels alongside pricing, context window, and vision support.

Uncataloged custom models on generic/proxy protocol clients (`openai-chat`, `openai-responses`, `ant-messages`, `google-genai`, `mmsp`) and official vendor clients routed to a custom `base_url` default to `[]`, so owners who want reasoning controls on those relays must opt in by declaring supported `thinking_levels` in model settings (and uncataloged official-default endpoints still require explicit declaration for `xhigh` or `max`).

If a manually configured or opted-in endpoint rejects a thinking parameter at runtime, the harness adds no thinking-specific retry and surfaces the error until the user updates `thinking_levels`.

Separating draft picks from Agent settings changes the earlier behavior where changing the draft picker also saved a new Agent default.

Existing `.project_config.toml` files predate `thinking_levels`, so the opt-in `[]` default would silently drop thinking from models that had it.

A one-time backfill on the server's read keeps each such row's earlier behavior instead: a catalog preset still on its catalog route receives the catalog's levels, and an uncataloged or redirected row whose client used to send a thinking level receives the tiers it was offered before (all five positive tiers on generic chat clients, the client's own set on an official client at a custom `base_url`), while `openai-chat` and non-chat rows stay `[]`.

The file is stamped once migrated, so a row added or cleared afterwards keeps the opt-in default; the cost is that relays which rejected `xhigh` or `max` before still do until their owner narrows `thinking_levels`.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **Leaving unconfigured Sessions unset instead of synthesizing `"medium"`**: Inventing a fallback `"medium"` when neither Agent nor Project `[default_chat]` sets a level overrides adapter/provider defaults and, under downward-first clamping, silently forces `["low", "high", "max"]` models (`DeepSeek-V4.1`, `GLM-5.3`, `Kimi-K3`) down to `"low"`.

  Keeping unconfigured Sessions at `undefined` omits `UniConfig.thinking_level`, while nearest-positive-tier clamping with upward tie-breaking maps an explicit inherited `"medium"` onto `"high"` rather than minimum effort.

- **Opt-in `[]` baseline on generic/relay routes plus explicit catalog declarations**: Guessing `["low", "medium", "high"]` on uncataloged generic/proxy clients (`openai-responses`, `ant-messages`, `google-genai`, `mmsp`) or custom `base_url` relays causes non-reasoning models and strict proxies to fail on first turn with HTTP 400 or 422, especially when `thinking_summary` triggers synthetic thinking blocks.

  Defaulting uncataloged generic/relay routes to `[]` (and omitting both `UniConfig.thinking_level` and `UniConfig.thinking_summary`) keeps arbitrary relays safe out of the box, while explicit `thinkingLevels` on built-in catalog presets, matched vLLM templates, and vendor baselines on canonical official endpoints preserve full support for known models without guessing `"xhigh"` or `"max"`.

- **Rejecting runtime HTTP 400 retry (mirroring `image_rejected`)**: Unlike image inputs — which succeed on the vast majority of turns and fail only on occasional unsupported attachments — an incompatible provider or relay rejects `thinking_level` deterministically on every new session.

  Retrying silently adds latency, doubles failed requests, and introduces ad-hoc AMSP `ErrorCode` values and trace-replay suppression state for what is a static model-configuration issue. Failing fast and surfacing the upstream error verbatim lets the user fix `thinking_levels` once in model settings.

- **Rejecting background capability probing and auto-persisting discovered tiers**: While HTTP 400 rejections typically do not bill, probing which tiers succeed sends billable `200 OK` requests and consumes rate-limit quota without user consent, and silently mutating `.project_config.toml` creates opaque side effects on disk.

  Capability discovery belongs either in free, read-only provider metadata endpoints (such as OpenRouter's `/models` `supported_parameters`) or behind an explicit user-triggered "test model" action in settings.

- **Clamping inherited levels while rejecting invalid explicit pins**: Failing `POST /api/sessions/:sessionId/switch-model` or `run_subagent` when an inherited tier is absent from the target model's supported set would break routine model transitions.

  Clamping keeps switches and subagents smooth, while HTTP 400 on direct `PATCH`, session creation, or `/thinking` catches mistyped explicit requests immediately.

- **Clamping inside MMSP alone**: Generic Responses and Messages clients serve arbitrary third-party model IDs across OpenRouter, ModelScope, and custom proxies.

  MMSP cannot know which upstream model accepts `xhigh`, `none`, or any thinking parameter at all, and the Web App and CLI still need capability lists before sending any request.

- **Keeping draft picks writing through to Agent config**: Writing draft choices into `system_config.yaml` mutates shared Agent state across models; keeping permanent defaults in Agent settings and `[default_chat]` matches how model selection and approval mode already behave.

- **Doing nothing**: Responses gateways and relays keep failing with HTTP 400 or 422 on unsupported tiers or synthetic thinking blocks, non-reasoning routes keep showing pointless compaction modals, and hybrid models still cannot turn extended thinking off.

## Prior art
[prior-art]: #prior-art

Fast-mode protocol detection in the model layer already derives wire support from the resolved MMSP client type before any network call.

Per-model `context_window` and `vision` fields in `.project_config.toml` establish seeding model traits from the built-in catalog into Project config so the core engine stays vendor-neutral.

Multi-provider coding tools such as `pi`, Cursor, Zed Assistant, and OpenRouter's playground likewise default unknown custom models to non-reasoning (opt-in), gate reasoning controls per model capability, leave unpinned requests unset, and fail fast on invalid upstream parameters.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- On the models settings page, should `thinking_levels` appear directly on each model row or inside an advanced configuration section?

- When `thinkingLevels` is `[]`, should the composer hide the thinking control completely or show a disabled control with a plain reason?

## Future possibilities
[future-possibilities]: #future-possibilities

Once model entries declare thinking capabilities, integer token-budget providers could map discrete tiers onto optional numeric budget presets without changing core engine contracts.

Reading free, read-only provider metadata endpoints (such as OpenRouter's `/models` `supported_parameters` or vLLM `/models`) could prefill `thinking_levels` automatically when adding custom models, and model settings could offer an explicit, user-triggered "test model" action for custom relays without sending unsolicited background probes.

---

## Changes

### v1.0.0

- Initial version.
