# PRFC-0040 Model Thinking Capabilities

[中文版](PRFC-0040-model-thinking-capabilities.zh.md)

- Feature Name: `model-thinking-capabilities`
- Start Date: 2026-11-30

## Summary
[summary]: #summary

This RFC binds selectable thinking levels to per-model and per-protocol capabilities instead of showing one fixed five-level menu on every model.

Built-in catalog presets and `.project_config.toml` `[[models]]` entries declare which thinking levels a model accepts, including `"none"` where extended thinking can be turned off.

When a custom model omits that list, protocol baselines derived from what the routed [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) protocol client transmits on the wire supply a safe default.

When no thinking level is pinned on the Session, Agent, or Project `[default_chat]`, the resolved level stays unset (`undefined`) so the provider uses its native default; the core engine stays vendor-neutral, and AMSP adds no new record type or field.

## Motivation
[motivation]: #motivation

### One fixed level list breaks across gateways and models

Today the Web App and CLI offer `low`, `medium`, `high`, `xhigh`, and `max` on every model.

Neither the built-in model catalog nor `.project_config.toml` records whether a model supports reasoning control or which effort tiers it accepts.

This causes four issues in daily use:

First, protocols whose [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) client currently ignores `thinking_level` on the wire (such as generic Chat Completions outside Mistral today) still display all five levels.

Changing that picker sends nothing on the wire, yet still opens a modal advising the user to run `/compact`.

Second, OpenAI Responses gateways such as OpenRouter and ModelScope forward `reasoning.effort` verbatim without vendor-side clamping.

Selecting `xhigh` or `max` on a model that only accepts `low`, `medium`, and `high` fails with HTTP 400, and non-reasoning models fail with HTTP 400 when any `reasoning.effort` value is sent.

Third, `"none"` is hidden in the Web picker and CLI `/thinking`, and the Agent runtime settings form cannot clear a saved level back to unset.

Hybrid models such as Claude, Gemini Flash, GPT-5, GPT-6, Qwen3, and GLM support disabling extended thinking for faster turns, and vLLM Qwen3 chat templates require `"none"` to send `{ enable_thinking: false }`.

Fourth, picking a thinking level in the Web draft composer rewrites `model.thinking_level` in the Agent's `system_config.yaml`, and falling back to a hardcoded `"medium"` when unconfigured forces models with sparser ladders (such as `["low", "high", "max"]` on `DeepSeek-V4.1`, `GLM-5.3`, or `Kimi-K3`) away from their native default or down to `"low"` if clamped downward.

Finally, changing model or thinking settings on a fresh zero-turn Session warns about compaction when no cached history exists yet.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Core concepts

- **Thinking capability**: the ordered subset of canonical thinking levels (`none`, `low`, `medium`, `high`, `xhigh`, `max`) that a model accepts on the wire.

- **Thinking off support**: the presence of `"none"` inside a model's thinking capability, allowing extended thinking to be explicitly disabled.

- **Non-reasoning model**: a model whose thinking capability is `[]`, either because the model exposes no reasoning control or its routed protocol client transmits no thinking parameter.

- **Unset vs `"none"`**: leaving `thinking_level` unset (`undefined`) omits the parameter on the wire so the provider uses its native default, whereas `"none"` instructs the protocol client to disable extended thinking.

### What users see in the Web App and CLI

On a hybrid model with thinking off support, the composer picker offers `none` beside its supported effort tiers.

On a Responses gateway model limited to `low`, `medium`, and `high`, `xhigh` and `max` do not appear.

On a non-reasoning model or a protocol route whose client transmits no thinking parameter, the composer hides or disables the thinking control and explains plainly that the selected model does not expose configurable thinking levels.

In the Web draft composer, picking a level applies only to the current draft and the Session created from it, without rewriting the Agent's saved `system_config.yaml`.

In Agent settings, users can clear `model.thinking_level` back to unset so new chats follow `[default_chat]` or the model's native provider default.

In the CLI, `/thinking` lists the active model's supported levels and rejects unsupported levels with valid options listed.

### Unset defaults, switching models, and spawning subagents

When neither the Session, the Agent's `system_config.yaml`, nor Project `[default_chat]` sets a thinking level, the Session leaves `thinking_level` unset (`undefined`) and omits it on the wire so every model runs at its native provider default.

When an explicit configured or inherited level exists (from Agent config, Project `[default_chat]`, a draft or in-session model switch, or a `run_subagent` call), it may not appear verbatim in the target model's capability list.

Instead of failing with HTTP 400 or silently dropping a `"medium"` preference down to `"low"` on a `["low", "high", "max"]` model, the harness clamps positive tiers to the nearest supported positive tier, breaking ties upward (so `"medium"` maps to `"high"` on `["low", "high", "max"]`).

If the target model accepts no thinking parameter (`[]`), the harness omits `thinking_level` on the wire.

If a caller explicitly pins an unsupported level via `PATCH /api/sessions/:sessionId`, `POST /api/projects/:projectId/agents/:agentId/sessions`, or CLI `/thinking`, the server rejects the request with HTTP 400.

### Compaction prompts only appear when cached history is at risk

Prefix-cache invalidation only matters after at least one model request has run in the active context.

On a zero-turn Session, changing `thinking_level` applies immediately without showing a compaction warning.

The same applies right after a completed compaction or model switch before the next turn runs.

Models with empty thinking capability (`[]`) never trigger a thinking-switch compaction prompt.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Capability representation across catalog, Project config, and API

#### Built-in catalog and protocol baselines

Each built-in model catalog preset can declare an optional ordered `thinkingLevels` subset of `none`, `low`, `medium`, `high`, `xhigh`, and `max`.

Alongside catalog presets, the model layer defines a protocol baseline keyed by the routed [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) client type, reflecting what that client actually transmits on the wire:

- Protocol clients that ignore `thinking_level` or serve non-chat endpoints (image, embedding, speech, transcription, and web-tool clients, as well as generic Chat Completions routes for as long as the routed MMSP client transmits no reasoning parameter) return `[]`.

- Generic Responses protocol clients default to `["low", "medium", "high"]` for uncataloged custom models so third-party gateways avoid HTTP 400 rejections on `xhigh` or `max`.

- vLLM chat-template adapter clients default to `["none", "low", "medium", "high"]` so templates can receive both `{ enable_thinking: false }` and effort tiers.

- Direct vendor clients and native MMSP endpoints return the baseline effort tiers transmitted by their respective [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) protocol clients.

Because protocol baselines track what the routed MMSP client sends on the wire, if MMSP later maps `reasoning_effort` on generic Chat Completions or expands another client's wire support, that protocol baseline updates in one place without altering `.project_config.toml` schema or core execution.

Built-in catalog rows set explicit `thinkingLevels` wherever a model differs from its protocol baseline: non-reasoning models set `[]`, mandatory-reasoning models omit `"none"`, models with sparser ladders (such as `["low", "high", "max"]`) list their exact tiers, and flagship reasoning models include `"xhigh"` and `"max"`.

#### Project configuration

Each `[[models]]` entry in `.project_config.toml` gains an optional `thinking_levels` list of thinking level names.

Project seeding writes `thinking_levels` when creating a new Project, adding catalog models, or restoring model defaults.

For custom or pre-existing `[[models]]` entries, `thinking_levels` remains optional on disk:

- When `thinking_levels` is present on a `[[models]]` row, that list is authoritative, including `[]` for non-reasoning models.

- When `thinking_levels` is omitted, the host layer derives effective capabilities from the routed protocol baseline without rewriting `.project_config.toml` unprompted.

- Users can override `thinking_levels` per `[[models]]` row through the model settings API and UI when a custom model supports additional tiers.

#### Vendor-neutral core boundary

The core engine imports no model catalog tables and inspects no model IDs, provider IDs, or gateway hostnames.

Core assembly reads `thinking_levels` from the active model's Project config entry, falling back to the host-supplied protocol baseline when omitted on disk.

All clamping and wire omission inside the core engine operate solely on that resolved capability array.

#### Server HTTP model metadata

Model metadata returned by the server HTTP API exposes two resolved fields on each model entry:

- `thinkingLevels`: the effective ordered list of selectable thinking levels for this model.

- `supportsThinkingOff`: `true` if and only if `"none"` is present in `thinkingLevels`.

Model settings payloads also expose optional `configuredThinkingLevels` so settings forms can distinguish an explicit per-model override from a protocol-derived default.

### Unset vs explicit `"none"` semantics

The harness distinguishes omitting `thinking_level` from setting `"none"` across configuration, runtime state, and wire translation:

- **Unset (`undefined`)**: neither the Session, the Agent's `system_config.yaml`, nor Project `[default_chat]` specifies a level, or `thinkingLevels` is `[]`.

  The LLM request builder omits `thinking_level` from [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) `UniConfig`, preserving the model's native provider default instead of inventing a synthetic `"medium"` fallback.

- **Explicit `"none"`**: the caller or configuration chose `"none"` on a model where `supportsThinkingOff` is `true`.

  The LLM request builder maps `"none"` to `ThinkingLevel.NONE` in [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) `UniConfig` to disable extended thinking on the wire (for example, Anthropic `disabled`, Gemini `thinkingBudget: 0`, OpenAI Responses `effort: "none"`, or vLLM `{ enable_thinking: false }`).

Clearing the thinking setting in the Agent runtime form sends `model.thinkingLevel: null` to `PUT /api/projects/:projectId/agents/:agentId/config`, which removes `thinking_level` from `system_config.yaml`; omitting `model.thinkingLevel` in a partial update keeps the stored value unchanged.

Project `[default_chat].thinking_level` and the `run_subagent` tool's optional thinking parameter also accept `"none"` alongside positive tiers.

### AMSP record stability

Per [PRFC-0018](./PRFC-0018-amsp.md#reference-level-explanation), AMSP records form a closed vocabulary.

Allowing `"none"` across configuration and session parameters touches only configuration and API schemas; persisted and streamed AMSP records gain zero new record types, payload fields, or enum values:

- AMSP `ThinkingLevelName` already includes `"none"`, and `request_begin.thinking_level` is already optional.

- When `UniConfig.thinking_level` is sent on the wire (including `"none"`), `request_begin` records that value; when `UniConfig.thinking_level` is omitted, `request_begin` omits `thinking_level`.

- Model capability lists, Session pins, Agent defaults, and `run_subagent` arguments stay outside AMSP records.

### Deterministic clamping vs explicit HTTP `400` validation

#### Clamping rule for configured and inherited levels

Define `clampThinkingLevel(requested, supported)` over an explicit or inherited `requested` level (`ThinkingLevelName | undefined`) and the target model's `supported` capability list (`readonly ThinkingLevelName[] | undefined`):

- If `supported` is `undefined` (for example, a raw SDK call constructed without capability metadata), return `requested` unchanged.

- If `requested` is `undefined` or `supported` is empty (`[]`), return `undefined` so `thinking_level` stays off the wire.

- **When `requested === "none"`**: return `"none"` if `"none"` is in `supported`; otherwise return `undefined` rather than forcing a positive thinking tier.

- **When `requested` is a positive tier** (`low`, `medium`, `high`, `xhigh`, `max`): inspect only the positive tiers in `supported` along their canonical ordinal positions (`low` = 0, `medium` = 1, `high` = 2, `xhigh` = 3, `max` = 4):

  - If `requested` is in `supported`, return `requested`.

  - Otherwise, return the positive tier in `supported` with the smallest ordinal distance `|index(candidate) - index(requested)|`, breaking ties toward the higher tier (for example, `"medium"` on `["low", "high", "max"]` resolves to `"high"`, while `"xhigh"` on `["low", "medium", "high"]` resolves to `"high"`).

- **When `supported` contains no positive tiers** (such as `["none"]`), a positive `requested` tier returns `undefined` and never clamps to `"none"`.

#### Where clamping applies

- **Configured default resolution**: When Agent `model.thinking_level` or Project `[default_chat].thinking_level` sets a default level, core assembly clamps that configured value against the active model's `thinkingLevels`.

  When neither Agent config nor Project `[default_chat]` sets a level, no default is synthesized and the unpinned level remains `undefined`.

- **In-session model switch**: `POST /api/sessions/:sessionId/switch-model` clamps any existing Session thinking pin against the target model's `thinkingLevels`; if clamping yields `undefined`, the Session pin clears to `null` and updated Session metadata is returned.

- **Subagent spawning**: `run_subagent` clamps an inherited or valid `ThinkingLevelName` argument against the child model's `thinkingLevels` so a parent Agent without catalog knowledge cannot trigger an upstream HTTP 400 on the child Session.

  Strings outside `ThinkingLevelName` still fail tool-argument validation.

#### Where explicit HTTP `400` applies

- **Session PATCH**: passing `thinkingLevel: null` to `PATCH /api/sessions/:sessionId` clears the Session pin; passing a level outside the active model's `thinkingLevels` returns HTTP `400` `invalid_thinking_level` listing the supported levels.

- **Session creation**: passing an explicit `thinkingLevel` to `POST /api/projects/:projectId/agents/:agentId/sessions` outside the resolved model's `thinkingLevels` returns HTTP `400` `invalid_thinking_level`; omitting `thinkingLevel` leaves the newly created Session unpinned.

- **CLI flags and commands**: `--thinking` and `/thinking` validate against the target model's `thinkingLevels` and fail fast when unsupported.

### Web composer, draft scoping, and zero-turn compaction guards

#### Draft composer scoping

In the Web draft composer, selecting a thinking level updates local draft state instead of writing to `PUT /api/projects/:projectId/agents/:agentId/config`.

If the user switches the draft model after choosing a draft level, that draft choice clamps to the new model's `thinkingLevels`.

If the user has not chosen a draft level, the composer reflects the clamped Agent or Project `[default_chat]` default when configured, or the unset default state when neither is configured.

When the first message creates the Session, an explicit draft choice is sent as the initial Session `thinkingLevel` pin; otherwise `thinkingLevel` is omitted.

#### Active-session picker and non-reasoning presentation

The active-session thinking picker renders only the active model's `thinkingLevels`.

When `thinkingLevels` is empty (`[]`), the composer hides or disables the thinking control with a plain explanation and never prompts for compaction.

#### Suppressing zero-turn compaction warnings

Both the Web App and CLI `/thinking` check whether at least one model request has executed in the current open context:

- A fresh zero-turn Session has no upstream prefix cache or history to compact.

- A context immediately following a completed compaction or model switch with zero model requests since that boundary likewise has no uncompacted turns.

In both cases, changing `thinking_level` applies immediately without opening a compaction modal or printing a `/compact` warning.

## Invariants
[invariants]: #invariants

### Core thinking dispatch stays vendor-neutral

> However model definitions or gateway protocols evolve, the core engine resolves and transmits [thinking capability](./PRFC-0040-model-thinking-capabilities.md#guide-level-explanation) solely from declarative model configuration, without inspecting model identifiers, provider names, or gateway hosts.

This property preserves the boundary between model knowledge and request execution.

Catalog presets and protocol baselines belong to the model catalog and Project configuration layer, while the core engine sees only the capability list on the resolved model entry.

Breaking this invariant would force every new model family or gateway quirk to patch core execution logic.

### Exposed thinking levels stay within model capability

> However a caller interacts with a model through interactive pickers, commands, or session pins, selectable options never exceed that model's [thinking capability](./PRFC-0040-model-thinking-capabilities.md#guide-level-explanation), and configured or inherited levels clamp into it before reaching the wire.

Offering tiers that the active model or protocol client rejects turns routine choices into HTTP 400 errors or silent no-ops.

Unconfigured Sessions omit `thinking_level` to preserve native provider defaults, explicit pins outside declared capability fail fast, and configured or inherited levels clamp deterministically.

Breaking this invariant reintroduces silent wire no-ops, unintended effort downgrades, and avoidable gateway rejections.

### Thinking capability adds no AMSP record

> However [thinking capability](./PRFC-0040-model-thinking-capabilities.md#guide-level-explanation) and [thinking off support](./PRFC-0040-model-thinking-capabilities.md#guide-level-explanation) are configured or clamped, the [AMSP stream and Trace vocabulary](./PRFC-0018-amsp.md#reference-level-explanation) gains no new record type, payload field, or enum value.

Every reader of Trace files and AMSP event streams depends on a closed message vocabulary.

Request-start records already record the effective wire thinking level when sent and omit it when unset, keeping capability metadata in configuration and HTTP API responses.

Breaking this invariant would burden every replay and stream consumer with configuration metadata outside the event log.

## Drawbacks
[drawbacks]: #drawbacks

Every built-in reasoning model addition or refresh in the catalog must verify supported thinking levels alongside pricing, context window, and vision support.

Uncataloged custom Responses models default to `low`, `medium`, and `high`, so owners must enable `none` or `xhigh` in model settings when their custom endpoint supports them.

Separating draft picks from Agent settings changes the earlier behavior where changing the draft picker also saved a new Agent default.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **Leaving unconfigured Sessions unset instead of synthesizing `"medium"`**: Inventing a fallback `"medium"` when neither Agent nor Project `[default_chat]` sets a level overrides each provider's native default and, under downward-first clamping, silently forces `["low", "high", "max"]` models (`DeepSeek-V4.1`, `GLM-5.3`, `Kimi-K3`) down to `"low"`.

  Keeping unconfigured Sessions at `undefined` lets every model use its native default, while nearest-positive-tier clamping with upward tie-breaking maps an explicit inherited `"medium"` onto `"high"` rather than minimum effort.

- **Protocol baseline tied to MMSP wire support plus per-model overrides**: Deriving fallback capabilities from what the routed [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) client actually transmits handles custom models automatically and adapts naturally if a protocol client later gains reasoning support.

  Per-model overrides in the built-in catalog and `.project_config.toml` capture model-specific differences such as `"none"` support, sparser tier ladders, or `xhigh` and `max` ceilings.

- **Clamping inherited levels while rejecting invalid explicit pins**: Failing `POST /api/sessions/:sessionId/switch-model` or `run_subagent` when an inherited level is missing on the target model would break routine model transitions.

  Clamping keeps switches and subagents smooth, while HTTP 400 on direct `PATCH`, session creation, or `/thinking` catches mistyped explicit requests immediately.

- **Clamping inside [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) alone**: Generic Responses clients serve arbitrary third-party model IDs across OpenRouter, ModelScope, and custom proxies.

  [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) cannot know which upstream model accepts `xhigh` or `none`, and the Web App and CLI still need capability lists before sending any request.

- **Keeping draft picks writing through to Agent config**: Writing draft choices into `system_config.yaml` mutates shared Agent state across models; keeping permanent defaults in Agent settings and `[default_chat]` matches how model selection and approval mode already behave.

- **Doing nothing**: Responses gateways keep failing with HTTP 400 on `xhigh` and `max`, non-reasoning routes keep showing pointless compaction modals, and hybrid models still cannot turn extended thinking off.

## Prior art
[prior-art]: #prior-art

Fast-mode protocol detection in the model layer already derives wire support from the routed [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) client type before any network call.

Per-model `vision` and `max_tokens` fields in `.project_config.toml` establish seeding model traits from the built-in catalog into Project config so the core engine stays vendor-neutral.

Multi-provider coding tools such as Cursor, Zed Assistant, and OpenRouter's playground likewise gate reasoning controls per model capability and leave unpinned requests at the provider's default.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- Existing Projects carry `.project_config.toml` files saved before `thinking_levels` existed, and existing Agents may carry seeded `thinking_level` values in `system_config.yaml`.

  Whether unseeded preset rows consult the built-in catalog at read time or rely on protocol baselines until restored will follow repository backward-compatibility rules during implementation review.

- On the models settings page, should `thinking_levels` appear directly on each model row or inside an advanced configuration section?

- When `thinkingLevels` is `[]`, should the composer hide the thinking control completely or show a disabled control with a plain reason?

## Future possibilities
[future-possibilities]: #future-possibilities

Once model entries declare thinking capabilities, integer token-budget providers could map discrete tiers onto optional numeric budget presets without changing core engine contracts.

Gateway model discovery from OpenRouter or vLLM `/models` endpoints could prefill `thinking_levels` automatically when adding custom models.

---

## Changes

### v1.0.0

- Initial version.
