# PRFC-0040 Model Thinking Capabilities

[中文版](PRFC-0040-model-thinking-capabilities.zh.md)

- Feature Name: `model-thinking-capabilities`
- Start Date: 2026-11-30
- PRFC PR: none yet (native to this repository)
- Design Issue: [Prism-Shadow/penguin-harness#1959](https://github.com/Prism-Shadow/penguin-harness/issues/1959)
- Implementation PR: — (carried by its own implementation pull request once this RFC lands)

## Summary
[summary]: #summary

This RFC binds selectable thinking levels to per-model and per-protocol capabilities instead of showing one five-level list everywhere.

Catalog presets and Project model entries declare which thinking levels a model accepts, including `"none"` where thinking turns off.

When a custom model omits that list, protocol defaults from [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) routing supply a safe baseline.

[`packages/core`](https://github.com/Prism-Shadow/penguin-harness/tree/main/packages/core) stays vendor-neutral, and AMSP stream and Trace records add no new record type or field.

## Motivation
[motivation]: #motivation

### One fixed level list breaks across gateways and models

Today the Web App and CLI offer `low`, `medium`, `high`, `xhigh`, and `max` on every model.

See [`thinking-level.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/model-picker/thinking-level.ts) and [`thinking-command.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/cli/src/thinking-command.ts).

Neither [`catalog.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model-catalog/catalog.ts) nor [`project-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/project-config.ts) records whether a model supports reasoning or which effort tiers it accepts.

This causes four issues in daily use:

First, `openai-chat` gateways show all five levels even though [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) ignores `thinking_level` on generic Chat Completions outside Mistral.

Changing that picker sends nothing on the wire, yet still opens a modal telling the user to run `/compact`.

Second, `openai-responses` gateways such as OpenRouter and ModelScope forward `reasoning.effort` verbatim without vendor-side clamping.

Selecting `xhigh` or `max` on a model that only accepts `low`, `medium`, and `high` fails with HTTP 400.

Non-reasoning models on `openai-responses` also fail with HTTP 400 when any `reasoning.effort` value is sent.

Third, `"none"` is hidden in the Web picker and `/thinking`, and [`runtime-form.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/agents/runtime-form.ts) blocks clearing a saved level.

Hybrid models such as Claude, Gemini Flash, GPT-5, GPT-6, Qwen3, and GLM support disabling thinking for faster turns.

On `openai-chat-vllm-adapter`, `"none"` is also the only value that sends `{ enable_thinking: false }` to Qwen3 templates.

Fourth, picking a level in [`draft-view.tsx`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/chat/body/draft-view.tsx) overwrites `model.thinking_level` in the Agent configuration file.

Choosing `max` for a deep reasoning model leaves the picker stuck on `max` after switching to a fast model.

Finally, changing model or thinking settings on a fresh zero-turn Session warns about compaction when no context exists yet.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Core concepts

- **Thinking capability**: the ordered subset of `ThinkingLevelName` values `none`, `low`, `medium`, `high`, `xhigh`, and `max` that a model accepts.

- **Thinking off support**: the presence of `"none"` inside a model's thinking capability, allowing extended thinking to be turned off.

- **Non-reasoning model**: a model whose thinking capability is `[]`, either because it lacks reasoning control or its protocol ignores `thinking_level`.

- **Unset vs `"none"`**: omitting `thinking_level` keeps the provider's native default, whereas `"none"` instructs the protocol client to disable thinking.

### What users see in the Web App and CLI

On a hybrid model with thinking off support, the composer picker offers `none` beside its supported effort tiers.

On an `openai-responses` gateway model limited to `low`, `medium`, and `high`, `xhigh` and `max` do not appear.

On a non-reasoning model or an `openai-chat` model that ignores `thinking_level`, the composer hides or disables the thinking control.

Disabled controls explain plainly that the selected model does not expose configurable thinking levels.

In [`draft-view.tsx`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/chat/body/draft-view.tsx), picking a level applies only to the draft and the newly created Session.

Draft picks no longer rewrite the Agent's saved `system_config.yaml` file defined in [`default-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/default-config.ts).

In Agent settings, users can clear `model.thinking_level` back to unset so new chats follow Project or model defaults.

In the CLI, `/thinking` lists the active model's supported levels and rejects unsupported levels with valid options listed.

### Switching models and spawning subagents

During a mid-session model switch or `run_subagent` call, an inherited thinking level may exceed what the target model accepts.

Instead of failing with HTTP 400, the harness clamps inherited or fallback levels to the nearest supported tier.

If the target model accepts no thinking parameter and declares `[]`, the harness omits `thinking_level` on the wire.

If a caller explicitly pins an unsupported level via `PATCH /api/sessions/:id` or `/thinking`, the server returns HTTP 400.

### Compaction prompts only appear when cached history is at risk

Prefix-cache invalidation only matters after at least one model request has run in the active context.

On a zero-turn Session, changing `thinking_level` applies immediately without showing a compaction warning.

The same applies right after a completed compaction or model switch before the next turn runs.

Models with empty thinking capability never trigger a thinking-switch compaction prompt.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Capability representation across catalog, Project config, and API

#### Built-in catalog and protocol defaults

`ModelCatalogEntry` in [`library/model/src/model-catalog/catalog.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model-catalog/catalog.ts) gains an optional `thinkingLevels?: readonly ThinkingLevelName[]` field.

Levels follow the canonical ladder order: `none`, `low`, `medium`, `high`, `xhigh`, and `max`.

[`library/model/src/model-catalog/client-protocols.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model-catalog/client-protocols.ts) adds `protocolThinkingLevels` beside `fastModeProtocol`, keyed by [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) `routedClientType`:

- `openai-chat` and non-chat tool clients such as `openai-image`, `openai-embedding`, `openai-speech`, `openai-transcription`, `deepseek-webtool`, `deepseek-speech`, `deepseek-transcription`, and `jina-webtool` return `[]`.

- `openai-responses` defaults to `["low", "medium", "high"]` for uncataloged custom models so Responses gateways avoid `xhigh` or `max` HTTP 400 errors.

- `openai-chat-vllm-adapter` defaults to `["none", "low", "medium", "high"]` so vLLM templates receive both `{ enable_thinking: false }` and effort tiers.

- Official vendor clients `anthropic-official`, `ant-messages`, `openai-official`, `google-official`, `google-genai`, `deepseek-official`, `zai-official`, `moonshot-official`, `minimax-official`, and `mmsp` return their [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) baseline tiers.

Catalog rows set `thinkingLevels` wherever a model differs from its protocol baseline.

Non-reasoning models set `[]`, mandatory-reasoning models omit `"none"`, and flagship reasoning models include `"xhigh"` and `"max"`.

#### Project configuration

`ModelEntry` in [`packages/core/src/state/project-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/project-config.ts) gains an optional `thinking_levels?: ThinkingLevelName[]` field on `[[models]]`.

[`library/model/src/model-catalog/seed.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model-catalog/seed.ts) writes `thinking_levels` when seeding a new Project, adding new models, or restoring defaults.

For custom user-added models, `thinking_levels` stays optional in `.project_config.toml`:

- When `thinking_levels` is present on a `[[models]]` row, that list is authoritative, including `[]` for non-reasoning models.

- When `thinking_levels` is omitted, the server derives effective capabilities from `protocolThinkingLevels` without rewriting `.project_config.toml` unprompted.

- Users can override `thinking_levels` per `[[models]]` row via the model settings API and UI when custom models accept extra tiers.

#### Vendor-neutrality in core

[`packages/core`](https://github.com/Prism-Shadow/penguin-harness/tree/main/packages/core) imports no catalog data from [`library/model`](https://github.com/Prism-Shadow/penguin-harness/tree/main/library/model) and inspects no model IDs, provider IDs, or vendor hostnames.

[`packages/core/src/agent.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/agent.ts) reads `modelEntry.thinking_levels` from `ProjectConfig` and accepts host-resolved protocol defaults via `AgentAssembly` when omitted on disk.

All clamping and wire omission inside [`packages/core`](https://github.com/Prism-Shadow/penguin-harness/tree/main/packages/core) operate solely on that `ThinkingLevelName[]` array.

#### Server DTO projection

`ModelInfo` in [`library/model/src/model.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model.ts), re-exported under the same name in [`packages/server/src/api/types.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/server/src/api/types.ts), adds two resolved fields:

- `thinkingLevels: ThinkingLevelName[]`: the effective ordered list of selectable levels for this model.

- `supportsThinkingOff: boolean`: `true` if and only if `"none"` is present in `thinkingLevels`.

`ModelInfo` also adds optional `configuredThinkingLevels?: ThinkingLevelName[]` so the models settings form distinguishes user overrides from protocol defaults.

### Explicit `"none"` vs unset semantics

The harness separates omitting `thinking_level` from setting `"none"` across configuration, runtime, and wire translation:

- **Unset `undefined`**: no level is pinned on the Session, and either no fallback applies or `thinkingLevels` is `[]`.

  `GenerativeModel.requestConfig` in [`packages/core/src/llm/generative-model.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/llm/generative-model.ts) omits `thinking_level` from [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) `UniConfig`, preserving the provider's native default.

- **Explicit `"none"`**: the caller or config chose `"none"` on a model where `supportsThinkingOff` is `true`.

  `GenerativeModel.requestConfig` maps `"none"` to `ThinkingLevel.NONE` in [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) `UniConfig` to disable extended thinking on the wire.

  Examples include Anthropic `disabled` mode, Gemini `thinkingBudget: 0`, OpenAI Responses `effort: "none"`, and vLLM `{ enable_thinking: false }`.

In [`thinking-level-select.tsx`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/model-picker/thinking-level-select.tsx) and `runtimeUpdateOf` in [`packages/web/src/features/agents/runtime-form.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/agents/runtime-form.ts), clearing sends `model.thinkingLevel: null` to `PUT /api/projects/:p/agents/:a/config`.

Sending `null` deletes `thinking_level` from `system_config.yaml`, whereas omitting `model.thinkingLevel` in a partial merge preserves the stored value.

`[default_chat].thinking_level` in [`project-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/project-config.ts) and `SUBAGENT_THINKING_LEVELS` in [`run-subagent.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/run-subagent.ts) expand to `ThinkingLevelName` to allow `"none"` on hybrid models.

### AMSP record stability

Per [PRFC-0018](./PRFC-0018-amsp.md#reference-level-explanation), AMSP records form a closed vocabulary.

Allowing `"none"` across configuration, [`environment.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/interfaces/environment.ts), and [`project-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/project-config.ts) touches only configuration and session parameter schemas.

Persisted and streamed `AmspRecord` payloads in [`packages/amsp/src/records/types.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/amsp/src/records/types.ts) gain zero new record types, payload fields, or record enum values:

- [`packages/amsp/src/records/types.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/amsp/src/records/types.ts) already includes `"none"` in `ThinkingLevelName` and marks `request_begin.thinking_level` optional, while [`environment.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/interfaces/environment.ts) exports `THINKING_LEVEL_NAMES`.

- When `UniConfig.thinking_level` goes out on the wire, including `"none"`, `request_begin` records that value.

- When `UniConfig.thinking_level` is omitted, `request_begin` omits `thinking_level`.

- Capabilities on `ModelEntry` and `ModelInfo`, Session pins on `SessionRow`, Agent defaults, and `run_subagent` arguments stay outside `AmspRecord`.

### Deterministic clamping vs explicit HTTP `400` validation

#### Clamping rule for inherited and fallback state

Define `clampThinkingLevel` over a `requested` `ThinkingLevelName | undefined` and a `supported` `readonly ThinkingLevelName[] | undefined`:

- If `supported` is `undefined` on a raw SDK call without capability metadata, return `requested`.

- If `requested` is `undefined` or `supported` is empty `[]`, return `undefined` so `thinking_level` stays off the wire.

- Branch 1 for `requested === "none"`: return `"none"` when `"none"` is in `supported`, and return `undefined` when `"none"` is unsupported.

- Branch 2 for a positive tier from `low` to `max`: inspect only positive tiers in `supported`.

  Return `requested` if supported, else pick the nearest lower positive tier, else pick the nearest higher positive tier.

- Branch 3 when `supported` contains no positive tiers: return `undefined`, never clamping a positive tier to `"none"`.

A positive tier such as `"max"` or `"low"` never clamps to `"none"`.

An unsupported `"none"` falls back to `undefined` rather than forcing thinking on.

#### Where clamping applies

- **Config fallback resolution**: `configuredThinkingLevel` in [`packages/core/src/agent.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/agent.ts) resolves Agent, Project `default_chat`, then `"medium"`, and clamps against `thinkingLevels`.

  When `thinkingLevels` is `[]`, `configuredThinkingLevel` resolves to `undefined`.

- **In-session model switch**: `POST /api/sessions/:id/switch-model` in [`sessions.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/server/src/http/routes/sessions.ts) and [`session-manager.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/server/src/runtime/session-manager.ts) clamps an unsupported Session pin to the target model.

  If the clamped result is `undefined`, the stored Session pin clears to `null` and updated `SessionInfo` returns.

- **Subagent spawning**: [`run-subagent.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/run-subagent.ts) clamps inherited or valid `ThinkingLevelName` arguments to the child model's `thinkingLevels`.

  This prevents a parent Agent without catalog knowledge from triggering an upstream HTTP 400 on the child Session.

  Strings outside `ThinkingLevelName` still fail tool validation.

#### Where explicit HTTP `400` applies

- **Session PATCH**: passing `thinkingLevel: null` to `PATCH /api/sessions/:id` in [`sessions.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/server/src/http/routes/sessions.ts) clears the Session pin.

  Passing a `thinkingLevel` outside the Session model's `thinkingLevels` returns HTTP `400` `invalid_thinking_level` naming supported levels.

- **Session creation**: passing `SessionCreateRequest.thinkingLevel` to `POST /api/projects/:p/agents/:a/sessions` in [`packages/server/src/api/types.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/server/src/api/types.ts) outside the resolved model's `thinkingLevels` returns HTTP `400` `invalid_thinking_level`.

  Omitting `SessionCreateRequest.thinkingLevel` leaves the newly created Session unpinned.

- **CLI flags and commands**: `--thinking` and `/thinking` in [`thinking-command.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/cli/src/thinking-command.ts) validate against the target model's `thinkingLevels` and fail fast.

### Web composer, draft scoping, and zero-turn compaction guards

#### Draft composer scoping

In [`packages/web/src/features/chat/body/draft-view.tsx`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/chat/body/draft-view.tsx), picking a thinking level updates local draft state instead of calling `PUT /api/projects/:p/agents/:a/config`.

When the user switches the draft model after picking a level, that draft pick clamps to the new model's `thinkingLevels`.

If the user has not picked a draft level, the displayed level re-derives from the clamped Agent and Project fallback.

When the first message creates the Session, an explicit draft pick goes out as the initial Session `thinkingLevel` pin.

#### Active-session picker and non-reasoning presentation

[`thinking-level-select.tsx`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/model-picker/thinking-level-select.tsx) receives the active model's `thinkingLevels` instead of reading `SELECTABLE_THINKING_LEVELS` from [`thinking-level.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/model-picker/thinking-level.ts).

When `thinkingLevels` is empty, the composer hides or disables the thinking control with a clear reason and skips `needsThinkingSwitchConfirm`.

#### Fixing misleading zero-turn compaction warnings

`prefixCacheAtRisk` in [`thinking-level.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/model-picker/thinking-level.ts) and `/thinking` in [`packages/cli/src/commands/chat.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/cli/src/commands/chat.ts) check whether any model request ran in the active context:

- A fresh zero-turn Session created via sidebar, API, or CLI `--resume` has no upstream prefix cache or history to compact.

- A context opened via completed compaction or `POST /switch-model` with zero model requests since that boundary has no uncompacted turns.

In both cases, Web applies the thinking switch immediately without opening the compaction modal.

Likewise, CLI prints a direct confirmation without advising `/compact`.

## Invariants
[invariants]: #invariants

### Core thinking dispatch stays vendor-neutral

> However model definitions or gateway protocols evolve, the core engine resolves and transmits [thinking capability](./PRFC-0040-model-thinking-capabilities.md#guide-level-explanation) solely from declarative model configuration, without inspecting model identifiers, provider names, or gateway hosts.

This property preserves the boundary between model knowledge and request execution.

Catalog presets and protocol defaults belong to the catalog and Project seeding layer.

The core engine sees only the capability list on the configured model entry.

Breaking this invariant would force every new model family or gateway quirk to patch core execution logic.

### Exposed thinking levels stay within model capability

> However a caller interacts with a model through interactive pickers, commands, or session pins, selectable options never exceed that model's [thinking capability](./PRFC-0040-model-thinking-capabilities.md#guide-level-explanation), and inherited fallbacks clamp into it before reaching the wire.

Offering tiers that the active model or protocol rejects turns routine choices into HTTP 400 errors or silent no-ops.

Explicit pins outside declared capability fail fast, while inherited levels from switches, subagents, or defaults clamp deterministically.

Breaking this invariant reintroduces silent wire no-ops and avoidable gateway rejections.

### Thinking capability adds no AMSP record

> However [thinking capability](./PRFC-0040-model-thinking-capabilities.md#guide-level-explanation) and [thinking off support](./PRFC-0040-model-thinking-capabilities.md#guide-level-explanation) are configured or clamped, the [AMSP stream and Trace vocabulary](./PRFC-0018-amsp.md#reference-level-explanation) gains no new record type, payload field, or enum value.

Every reader of Trace files and AMSP event streams depends on a closed message vocabulary.

Request-start records already record the effective wire thinking level when sent and omit it when unset.

Model capabilities remain in configuration and HTTP API metadata.

Breaking this invariant would burden every replay and stream consumer with configuration metadata outside the event log.

## Drawbacks
[drawbacks]: #drawbacks

Every built-in reasoning model refresh in [`catalog.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model-catalog/catalog.ts) must now verify supported thinking levels alongside pricing, context window, and vision.

Custom `openai-responses` models default to `low`, `medium`, and `high`, so users must enable `none` or `xhigh` when supported.

Separating draft picks from Agent settings changes the earlier flow where changing the draft picker saved a new Agent default.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

**Protocol baseline plus per-model override**: deriving defaults from the routed [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) client handles custom models automatically.

Per-model overrides in [`catalog.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model-catalog/catalog.ts) and `.project_config.toml` capture model-specific differences such as `"none"` support or `xhigh` ceilings.

**Clamping inherited levels while rejecting invalid explicit pins**: rejecting inherited pins on `POST /switch-model` or `run_subagent` would break cross-model transitions.

Clamping keeps model transitions smooth, while HTTP 400 on direct `PATCH` or `/thinking` catches mistyped explicit requests right away.

**Alternative: clamp everything inside [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol)**: generic `OpenaiResponsesClient` serves arbitrary model IDs across OpenRouter, ModelScope, and custom proxies.

[MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) cannot know which third-party model accepts `xhigh` or `none`, and the UI still needs capability metadata before sending requests.

**Alternative: keep draft picks writing through to Agent config**: writing draft picks into `system_config.yaml` mutates shared Agent state across models.

Keeping permanent defaults in Agent settings and `[default_chat]` matches how model selection and approval mode work in active sessions.

**Impact of doing nothing**: `openai-responses` gateways keep failing with HTTP 400 on `xhigh` and `max`.

Meanwhile, `openai-chat` users keep seeing pointless compaction modals, and hybrid models still cannot turn thinking off.

## Prior art
[prior-art]: #prior-art

`fastModeProtocol` in [`library/model/src/model-catalog/client-protocols.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model-catalog/client-protocols.ts) already derives wire support from [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) `routedClientType` before any network call.

`ModelEntry.vision` and `ModelEntry.max_tokens` in [`project-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/project-config.ts) establish seeding model traits from [`catalog.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model-catalog/catalog.ts) so [`packages/core`](https://github.com/Prism-Shadow/penguin-harness/tree/main/packages/core) stays vendor-neutral.

Multi-provider coding tools such as Cursor, Zed Assistant, and OpenRouter's playground likewise gate reasoning menus per model capability.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- Existing Projects carry `.project_config.toml` files saved before `thinking_levels` existed.

  Should unseeded preset rows consult [`catalog.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model-catalog/catalog.ts) at read time, or rely strictly on `protocolThinkingLevels` until users add new models?

  Per repository backward-compatibility rules, the implementation PR will present the options and let the user decide before changing disk reads.

- On the models settings page, should `thinking_levels` appear directly on every card or inside an advanced section for custom models?

- When `thinkingLevels` is `[]`, should the composer hide the thinking button completely or show a disabled badge with a tooltip?

## Future possibilities
[future-possibilities]: #future-possibilities

Once model entries declare thinking capabilities, integer token-budget providers could map discrete tiers onto optional numeric budget presets without touching [`packages/core`](https://github.com/Prism-Shadow/penguin-harness/tree/main/packages/core).

Gateway model discovery from OpenRouter or vLLM `/models` endpoints could prefill `thinking_levels` automatically when adding custom models.

---

## Changes

### v1.0.0

- Initial version.
