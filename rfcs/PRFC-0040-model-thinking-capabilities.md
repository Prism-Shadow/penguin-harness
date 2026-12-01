# PRFC-0040 Model Thinking Capabilities

[中文版](PRFC-0040-model-thinking-capabilities.zh.md)

- Feature Name: `model-thinking-capabilities`
- Start Date: 2026-11-30

## Summary
[summary]: #summary

This RFC binds selectable thinking levels to per-model and per-protocol capabilities instead of showing one fixed five-level menu on every model.

Built-in catalog presets and `.project_config.toml` `[[models]]` entries declare which thinking levels a model accepts, including `"none"` where extended thinking can be turned off.

When a custom model omits that list, protocol baselines derived from what the routed [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) protocol client transmits on the wire supply a safe default.

When no thinking level is pinned on the Session, Agent, or Project `[default_chat]`, the resolved level stays unset (`undefined`), omitting `UniConfig.thinking_level` so no synthetic effort tier is injected; the core engine stays vendor-neutral in thinking dispatch, and AMSP adds no new record type or field.

## Motivation
[motivation]: #motivation

### One fixed level list breaks across gateways and models

Today the Web App and CLI offer `low`, `medium`, `high`, `xhigh`, and `max` on every model.

Neither the built-in model catalog nor `.project_config.toml` records whether a model supports reasoning control or which effort tiers it accepts.

This causes five issues in daily use:

First, protocols whose MMSP client currently ignores `thinking_level` on the wire (such as generic Chat Completions outside Mistral today) still display all five levels.

Changing that picker sends nothing on the wire, yet still opens a modal advising the user to run `/compact`.

Second, OpenAI Responses gateways such as OpenRouter and ModelScope forward `reasoning.effort` verbatim without vendor-side clamping.

Selecting `xhigh` or `max` on a model that only accepts `low`, `medium`, and `high` fails with HTTP 400, and non-reasoning models fail with HTTP 400 when any `reasoning.effort` value is sent.

Third, `"none"` is hidden in the Web picker and CLI `/thinking`, and the Agent runtime settings form cannot clear a saved level back to unset.

Hybrid models whose protocol adapters support disabling or minimizing extended thinking (such as Claude, Gemini Flash, GPT-5, GPT-6, and Qwen3) cannot expose `"none"` for faster turns, and vLLM Qwen3 chat templates require `"none"` to send `{ enable_thinking: false }`.

Fourth, picking a thinking level in the Web draft composer rewrites `model.thinking_level` in the Agent's `system_config.yaml`, and falling back to a hardcoded `"medium"` when unconfigured forces models with sparser ladders (such as `["low", "high", "max"]` on `DeepSeek-V4.1`, `GLM-5.3`, or `Kimi-K3`) away from their default behavior or down to `"low"` if clamped downward.

Finally, changing model or thinking settings on a fresh zero-turn Session warns about compaction when no cached history exists yet.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Core concepts

- **Thinking capability**: the canonically ordered subset of thinking levels (`none`, `low`, `medium`, `high`, `xhigh`, `max`) that a model entry exposes as distinct selectable options on its routed protocol client.

- **Thinking off support**: the presence of `"none"` inside a model's thinking capability, indicating that the model and its routed protocol client support disabling (or setting minimal) extended thinking rather than clamping `"none"` back to a positive effort tier.

- **No configurable thinking (`[]`)**: an empty thinking capability, covering both non-reasoning models and always-reasoning models or protocol routes that expose no effort parameter.

- **Unset vs `"none"`**: leaving `thinking_level` unset (`undefined`) omits `UniConfig.thinking_level` (leaving thought-summary streaming governed independently by `UniConfig.thinking_summary`), whereas `"none"` sends `ThinkingLevel.NONE` to turn extended thinking off on routes that support it.

### What users see in the Web App and CLI

On a hybrid model with thinking off support, the composer picker offers `none` beside its supported effort tiers.

On a Responses gateway model limited to `low`, `medium`, and `high`, `xhigh` and `max` do not appear.

On a non-reasoning model or a protocol route whose client transmits no thinking parameter, the composer hides or disables the thinking control and explains plainly that the selected model does not expose configurable thinking levels.

In the Web draft composer, picking a level applies only to the current draft and the Session created from it, without rewriting the Agent's saved `system_config.yaml`.

In Agent settings, users can clear `model.thinking_level` back to unset so new chats follow `[default_chat]` or the model's native provider default.

In the CLI, `/thinking` lists the active model's supported levels and rejects unsupported levels with valid options listed.

### Unset defaults, switching models, and spawning subagents

When neither the Session, the Agent's `system_config.yaml`, nor Project `[default_chat]` sets a thinking level, the Session leaves `thinking_level` unset (`undefined`) and omits `UniConfig.thinking_level` instead of injecting a synthetic `"medium"` tier.

When an explicit configured or inherited preference exists (resolved once from `Session pin -> Agent config -> Project [default_chat]`, a draft or in-session model switch, or a `run_subagent` call), that winning preference may not appear verbatim in the target model's capability list.

For configured defaults, switches, and subagents, the harness clamps positive tiers to the nearest supported positive tier, breaking ties upward (so `"medium"` maps to `"high"` on `["low", "high", "max"]`).

If clamping yields `undefined` (for example, when the target capability is `[]`, or `"none"` is requested on a model without `"none"`), the request omits `UniConfig.thinking_level` rather than falling back to a lower-precedence config tier.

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

Each built-in model catalog preset can declare an optional `thinkingLevels` subset in canonical order (`none`, `low`, `medium`, `high`, `xhigh`, `max`), listing only levels that produce distinct wire behavior on that preset's routed client.

Alongside catalog presets, the model layer defines a protocol baseline keyed by the model entry's effective MMSP client type (resolved across the model row, its `[providers.<id>]` group, and MMSP routing), reflecting what that client can express on the wire when per-model metadata is absent:

- Protocol clients that ignore `thinking_level` or serve non-chat endpoints (image, embedding, speech, transcription, and web-tool clients, as well as generic Chat Completions routes while the routed MMSP client maps no reasoning parameter) return `[]`.

- Generic Responses protocol clients default to `["low", "medium", "high"]` for uncataloged custom models so third-party gateways avoid HTTP 400 rejections on `xhigh` or `max`, while unpinned Sessions still omit `thinking_level` on non-reasoning endpoints.

- vLLM chat-template adapter clients resolve capabilities from the adapter's matched template profile (for example, `["none", "medium"]` on boolean-only `enable_thinking` templates or discrete supported tiers on `reasoning_effort` templates, and `[]` for unmatched custom model IDs unless overridden on the row).

- Direct vendor clients and native MMSP endpoints return the baseline effort tiers expressible by their respective MMSP protocol clients.

Because protocol baselines track what the effective MMSP client sends on the wire, if MMSP later maps `reasoning_effort` on generic Chat Completions or expands another client's wire support, that protocol baseline updates in one place without altering `.project_config.toml` schema or core execution.

Built-in catalog rows set explicit `thinkingLevels` wherever a model differs from its protocol baseline: models without configurable effort set `[]`, mandatory-reasoning models omit `"none"`, models whose adapter would clamp `"none"` back to a positive tier omit `"none"`, models with sparser ladders (such as `["low", "high", "max"]`) list their exact tiers, and models supporting higher tiers include `"xhigh"` and `"max"`.

#### Project configuration

Each `[[models]]` entry in `.project_config.toml` gains an optional `thinking_levels` list of canonical thinking level names (deduplicated and normalized to canonical order on read and write).

Project seeding writes explicit catalog `thinking_levels` declarations when creating a new Project, adding catalog models, or restoring model defaults, without materializing derived protocol baselines onto disk.

For custom or pre-existing `[[models]]` entries, `thinking_levels` remains optional on disk:

- When `thinking_levels` is present on a `[[models]]` row, that stored declaration is authoritative, including `[]`.

- When `thinking_levels` is omitted on a custom row, the host layer derives effective capabilities from the row's resolved protocol baseline without rewriting `.project_config.toml` unprompted (how pre-existing catalog preset rows without `thinking_levels` resolve is tracked under [Unresolved questions](#unresolved-questions)).

- Partial model edits (such as updating credentials or pricing) preserve any stored `thinking_levels` intact, while model settings allow explicitly setting `thinking_levels` (including `[]`) or clearing it back to baseline inheritance.

#### Vendor-neutral core boundary

For thinking resolution and dispatch, the core engine imports no model catalog tables and inspects no model IDs, provider IDs, or gateway hostnames.

Core assembly reads `thinking_levels` from the active model's Project config entry, falling back to the host-supplied protocol baseline when omitted on disk.

All clamping and wire omission inside the core engine operate solely on that resolved capability array.

#### Server HTTP model metadata

Model metadata returned by the server HTTP API exposes two resolved fields on each model entry:

- `thinkingLevels`: the effective canonically ordered list of selectable thinking levels for this model.

- `supportsThinkingOff`: `true` if and only if `"none"` is present in `thinkingLevels`.

Model settings payloads also expose optional `configuredThinkingLevels` so settings forms can distinguish an explicit `thinking_levels` array stored on the row from an inherited baseline.

### Unset vs explicit `"none"` semantics

The harness distinguishes omitting `thinking_level` from setting `"none"` across configuration, runtime state, and wire translation:

- **Unset (`undefined`)**: neither the Session, the Agent's `system_config.yaml`, nor Project `[default_chat]` specifies a level, or clamping the winning preference against `thinkingLevels` yields `undefined`.

  The LLM request builder omits `thinking_level` from MMSP `UniConfig` (while keeping `UniConfig.thinking_summary` governed independently), avoiding any synthetic `"medium"` effort fallback.

- **Explicit `"none"`**: the resolved level is `"none"` on a model where `supportsThinkingOff` is `true`.

  The LLM request builder maps `"none"` to `ThinkingLevel.NONE` in MMSP `UniConfig` so the adapter disables or minimizes extended thinking on the wire (for example, Anthropic `disabled`, Gemini `MINIMAL`, OpenAI Responses `effort: "none"`, or vLLM `{ enable_thinking: false }`).

Clearing the thinking setting in the Agent runtime form sends `config.model.thinkingLevel: null` to `PUT /api/projects/:projectId/agents/:agentId/config`, which removes `thinking_level` from `system_config.yaml`; omitting `config.model.thinkingLevel` in a partial update keeps the stored value unchanged.

New Agents are seeded without `model.thinking_level`, and running **Update kernel** clears unedited legacy `runtime` tabs that still match a recorded default seed while preserving hand-edited Agent configs.

Project `[default_chat].thinking_level` and the `run_subagent` tool's optional thinking parameter also accept `"none"` alongside positive tiers; `run_subagent` keeps the full static `ThinkingLevelName` enum in its schema across the context so model or pin changes never mutate the cached tool prefix (existing Agents adopt the widened tool schema through **Update kernel** on unedited `tools` tabs).

### AMSP record stability

Persisted Trace files and `/api/amsp/v1` Session streams keep a closed record vocabulary unless a fact cannot be represented otherwise.

Allowing `"none"` across configuration and session parameters touches only configuration and HTTP API schemas; persisted and streamed AMSP records gain zero new record types, payload fields, or enum values:

- AMSP `ThinkingLevelName` already includes `"none"`, and `request_begin.thinking_level` is already optional.

- Before each LLM attempt (including retries and compaction requests), `request_begin` records the normalized `ThinkingLevelName` handed to MMSP in `UniConfig.thinking_level` (including `"none"`), and omits `thinking_level` whenever `UniConfig.thinking_level` is omitted; absent remains "unset or pre-field historical record" for readers.

- Model capability lists, Session pins, and Agent defaults add no dedicated AMSP fields (`run_subagent` arguments continue to travel inside ordinary `tool_call` records as usual).

### Deterministic clamping vs explicit HTTP `400` validation

#### Clamping rule for configured and inherited levels

Given a single winning `requested` preference (`ThinkingLevelName | undefined`) and the target model's `supported` capability list (`readonly ThinkingLevelName[] | undefined`), clamping resolves as follows:

- If `supported` is `undefined` (for example, a direct Core SDK call constructed without capability metadata), return `requested` unchanged.

- If `requested` is `undefined` or `supported` is empty (`[]`), return `undefined` so `thinking_level` stays off `UniConfig`.

- **When `requested === "none"`**: return `"none"` if `"none"` is in `supported`; otherwise return `undefined` rather than forcing a positive thinking tier.

- **When `requested` is a positive tier** (`low`, `medium`, `high`, `xhigh`, `max`): inspect only the positive tiers in `supported` along their canonical ordinal positions (`low` = 0, `medium` = 1, `high` = 2, `xhigh` = 3, `max` = 4):

  - If `requested` is in `supported`, return `requested`.

  - Otherwise, return the positive tier in `supported` with the smallest ordinal distance `|index(candidate) - index(requested)|`, breaking ties toward the higher tier (for example, `"medium"` on `["low", "high", "max"]` resolves to `"high"`, while `"xhigh"` on `["low", "medium", "high"]` resolves to `"high"`).

- **When `supported` contains no positive tiers** (such as `["none"]`), a positive `requested` tier returns `undefined` and never clamps to `"none"`.

#### Where clamping applies

- **Single-pass preference resolution**: For each request on a managed Session (including resumed Sessions whose stored pin may predate a capability edit), the harness selects at most one configured preference from `Session pin -> Agent model.thinking_level -> Project [default_chat].thinking_level` and clamps that single preference once against the active model's `thinkingLevels`.

  When clamping returns `undefined`, `UniConfig.thinking_level` is omitted directly without falling back to lower-precedence Agent or Project defaults; when none of the three is set, the level remains `undefined`.

- **In-session model switch**: During `POST /api/sessions/:sessionId/switch-model`, any outgoing summarization request runs with the outgoing model and its existing effective thinking level so its cached prefix stays intact.

  Only when the switch commits to the target model does the Session clamp its existing non-null Session pin against the target model's `thinkingLevels`: if clamping returns a tier, the committed Session pin updates to that tier; if clamping yields `undefined`, the Session pin clears to `null` (unpinned on the target model), and if the switch fails or aborts, the original model and pin remain unchanged.

- **Subagent spawning**: `run_subagent` resolves its explicit `thinking_level` argument (else the parent Session's active effective level) and clamps it against the child model's `thinkingLevels`; when clamping yields `undefined`, the spawn passes `null` to `createSession` so the child suppresses its own Agent/Project fallback and omits `thinking_level` on the wire, and persisted child metadata preserves that choice across revival.

  Strings outside `ThinkingLevelName` still fail tool-argument validation.

#### Where explicit HTTP `400` applies

- **Session PATCH**: passing `thinkingLevel: null` to `PATCH /api/sessions/:sessionId` clears the Session pin back to unpinned inheritance; passing a level outside the active model's `thinkingLevels` returns HTTP `400` `invalid_thinking_level` listing the supported levels.

- **Session creation**: passing an explicit `thinkingLevel` to `POST /api/projects/:projectId/agents/:agentId/sessions` outside the resolved model's `thinkingLevels` returns HTTP `400` `invalid_thinking_level` before creating the Session; omitting `thinkingLevel` leaves the newly created Session unpinned.

- **CLI flags and commands**: explicit `--thinking` flags and `/thinking` commands validate against the target model's `thinkingLevels` (while `/thinking default` or `/thinking unset` clears a Session pin) and fail fast with valid options listed when unsupported.

### Web composer, draft scoping, and zero-turn compaction guards

#### Draft composer scoping

In the Web draft composer, selecting a thinking level updates local draft state (including an option to return to the unpinned configured default) instead of writing to `PUT /api/projects/:projectId/agents/:agentId/config`.

If the user switches the draft model after choosing a draft level, that draft choice clamps to the new model's `thinkingLevels` (clearing back to unpinned if clamping yields `undefined`).

If the user has not chosen a draft level, the composer reflects the clamped Agent or Project `[default_chat]` default when configured, or the unset default state when neither is configured.

When the first message creates the Session, an explicit non-null draft choice is sent as the initial Session `thinkingLevel` pin; otherwise `thinkingLevel` is omitted.

#### Active-session picker and non-reasoning presentation

The active-session thinking picker renders the active model's `thinkingLevels` plus an explicit unpinned default option when a Session pin is set.

When `thinkingLevels` is empty (`[]`), the composer hides or disables the thinking control with a plain explanation and never prompts for compaction.

#### Suppressing zero-turn compaction warnings

Both the Web App and CLI `/thinking` check whether the open main-session context holds prior requests or retained history whose prefix cache is affected:

- A fresh Session with zero main-session model requests has no upstream prefix cache or history to compact.

- A context immediately following a completed compaction or closing model switch with zero model requests in the new context likewise has no uncompacted turns (whereas an open context retaining pre-switch turns after a lossless switch still holds history).

In those zero-history cases — or when the effective clamped thinking level does not change — updating `thinking_level` applies immediately without opening a compaction modal or printing a `/compact` warning.

## Invariants
[invariants]: #invariants

### Core thinking dispatch stays vendor-neutral

> However model definitions or gateway protocols evolve, the core engine resolves and dispatches each request's thinking level solely from declarative [thinking capability](./PRFC-0040-model-thinking-capabilities.md#guide-level-explanation), without inspecting model identifiers, provider names, or gateway hosts.

This property preserves the boundary between model knowledge and thinking execution.

Catalog presets and protocol baselines belong to the model catalog and Project configuration layer, while core thinking resolution sees only the capability list on the resolved model entry.

Breaking this invariant would force every new model family or gateway reasoning quirk to patch core execution logic.

### Exposed thinking levels stay within model capability

> However a managed Session interacts with a model through interactive pickers, commands, or session pins, selectable options never exceed that model's [thinking capability](./PRFC-0040-model-thinking-capabilities.md#guide-level-explanation), and configured or inherited preferences either clamp into that set or omit `thinking_level` before reaching `UniConfig`.

Offering tiers that the active model or protocol client rejects turns routine choices into HTTP 400 errors or silent no-ops.

Unconfigured Sessions omit `UniConfig.thinking_level`, explicit pins outside declared capability fail fast, and configured or inherited preferences clamp deterministically or omit the parameter when no compatible tier exists.

Breaking this invariant reintroduces silent wire no-ops, unintended effort downgrades, and avoidable gateway rejections.

### Thinking capability adds no AMSP record

> However [thinking capability](./PRFC-0040-model-thinking-capabilities.md#guide-level-explanation) and [thinking off support](./PRFC-0040-model-thinking-capabilities.md#guide-level-explanation) are configured or clamped, the [AMSP stream and Trace vocabulary](./PRFC-0018-amsp.md#reference-level-explanation) gains no new record type, payload field, or enum value.

Every reader of Trace files and AMSP event streams depends on a stable message vocabulary.

`request_begin` already records the normalized `thinking_level` handed to the LLM client and omits the field when unset, keeping capability metadata in configuration and HTTP API responses.

Breaking this invariant would burden every replay and stream consumer with configuration metadata outside the event log.

## Drawbacks
[drawbacks]: #drawbacks

Every built-in reasoning model addition or refresh in the catalog must verify supported thinking levels alongside pricing, context window, and vision support.

Uncataloged custom Responses models default to `low`, `medium`, and `high`, so owners must enable `none` or `xhigh` in model settings when their custom endpoint supports them.

Separating draft picks from Agent settings changes the earlier behavior where changing the draft picker also saved a new Agent default.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **Leaving unconfigured Sessions unset instead of synthesizing `"medium"`**: Inventing a fallback `"medium"` when neither Agent nor Project `[default_chat]` sets a level overrides adapter/provider defaults and, under downward-first clamping, silently forces `["low", "high", "max"]` models (`DeepSeek-V4.1`, `GLM-5.3`, `Kimi-K3`) down to `"low"`.

  Keeping unconfigured Sessions at `undefined` omits `UniConfig.thinking_level`, while nearest-positive-tier clamping with upward tie-breaking maps an explicit inherited `"medium"` onto `"high"` rather than minimum effort.

- **Protocol baseline tied to MMSP wire support plus per-model overrides**: Deriving fallback capabilities from what the resolved MMSP client actually expresses handles custom models automatically and adapts naturally if a protocol client later gains reasoning support.

  Per-model overrides in the built-in catalog and `.project_config.toml` capture model-specific differences such as `"none"` support, sparser tier ladders, or `xhigh` and `max` ceilings.

- **Clamping inherited levels while rejecting invalid explicit pins**: Failing `POST /api/sessions/:sessionId/switch-model` or `run_subagent` when an inherited tier is absent from the target model's supported set would break routine model transitions.

  Clamping keeps switches and subagents smooth, while HTTP 400 on direct `PATCH`, session creation, or `/thinking` catches mistyped explicit requests immediately.

- **Clamping inside MMSP alone**: Generic Responses clients serve arbitrary third-party model IDs across OpenRouter, ModelScope, and custom proxies.

  MMSP cannot know which upstream model accepts `xhigh` or `none`, and the Web App and CLI still need capability lists before sending any request.

- **Keeping draft picks writing through to Agent config**: Writing draft choices into `system_config.yaml` mutates shared Agent state across models; keeping permanent defaults in Agent settings and `[default_chat]` matches how model selection and approval mode already behave.

- **Doing nothing**: Responses gateways keep failing with HTTP 400 on `xhigh` and `max`, non-reasoning routes keep showing pointless compaction modals, and hybrid models still cannot turn extended thinking off.

## Prior art
[prior-art]: #prior-art

Fast-mode protocol detection in the model layer already derives wire support from the resolved MMSP client type before any network call.

Per-model `context_window` and `vision` fields in `.project_config.toml` establish seeding model traits from the built-in catalog into Project config so the core engine stays vendor-neutral.

Multi-provider coding tools such as Cursor, Zed Assistant, and OpenRouter's playground likewise gate reasoning controls per model capability and leave unpinned requests unset.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- Existing Projects carry `.project_config.toml` files saved before `thinking_levels` existed, and existing Agents carry seeded `thinking_level: "medium"` values in `system_config.yaml` until **Update kernel** or manual clearing removes them.

  Whether unseeded preset rows in `.project_config.toml` consult matching built-in catalog entries (when their effective connection still matches the catalog route) or rely on protocol baselines until restored will follow repository backward-compatibility rules during implementation review.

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
