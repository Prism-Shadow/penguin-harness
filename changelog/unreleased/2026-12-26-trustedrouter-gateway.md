# TrustedRouter gateway group

- **Date:** 2026-12-26
- **Type:** feature
- **Scope:** `model-catalog`, `core`, `ui`, `docs`, `plugins`
- **PR:** [#2549](https://github.com/Prism-Shadow/penguin-harness/pull/2549)

[中文版](2026-12-26-trustedrouter-gateway.zh.md)

[TrustedRouter](https://trustedrouter.com/?utm_source=penguin-harness) joined the built-in groups as an OpenAI-compatible gateway, between Runcrate and Z.AI in the default order. Its rows go to MMSP's generic Responses client at the preset base URL `https://api.trustedrouter.com/v1`, as OpenRouter's chat rows do. The group takes models added by hand (**Add model** on its header, `penguin config model add --provider trustedrouter`), which follow the group's endpoint and protocol. The `penguin-config` skill (`2026.12.26.1`) names `trustedrouter` among the groups that take them. Like every gateway group, it needs a key on the row or the group and is never sent the `OPENAI_API_KEY` from the environment. Provider logos show the mark of TrustedRouter's favicon in one colour.

## Rows

The group presets 21 chat models from Anthropic, DeepSeek, Google, Meta, MiniMax, Mistral, Moonshot, OpenAI, Qwen, Tencent, xAI and Z.AI. Ids, context windows, input modalities and prices were read from the gateway's public catalog API (`GET https://api.trustedrouter.com/v1/models`, no credential required) on 2026-12-26. The API publishes no cache-write price, so `cache_write` carries the input price. Rows whose price steps up with prompt size record the base tier.

## App attribution

Requests to `trustedrouter.com` hosts carry `HTTP-Referer: https://penguin.ooo/` and `X-Title: PenguinHarness`. Links to TrustedRouter's site carry `utm_source=penguin-harness`.

## Existing Projects

A new Project carries the group right away. An existing Project picks the rows up through **Add new models** on the models page, which also writes the group's endpoint and protocol.
