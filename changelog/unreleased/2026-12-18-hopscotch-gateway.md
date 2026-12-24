# Hopscotch gateway group

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `model-catalog`, `web`, `cli`, `docs`, `plugins`

[中文版](2026-12-18-hopscotch-gateway.zh.md)

[Hopscotch](https://docs.hopscotchlabs.ai/integrations/overview) joined the built-in groups as an OpenAI-compatible LLM router, between Runcrate and Z.AI in the default order. Its rows go to MMSP's generic Chat Completions client at the preset base URL `https://api.hopscotchlabs.ai/v1`, the same path the Runcrate, Atlas Cloud and SiliconFlow gateway groups take, so the group needed no new client. As on Runcrate, the group pins `openai-chat` and takes models added by hand (**Add model** on its header, `penguin config model add --provider hopscotch`), which follow the group's endpoint and protocol: the router serves many more models than the catalog presets, each under a pinned `provider/model` id. The `penguin-config` skill (`2026.12.18.1`) names `hopscotch` among the groups that take models added by hand. Like every gateway group, it records the `OPENAI_*` pair and never falls back to it, so a Hopscotch row needs a key of its own or the group's.

## Rows

Ids, context windows, input modalities and prices were read from the router's catalog API (`GET https://api.hopscotchlabs.ai/v1/models`, which needs a key) on 2026-12-18. Its rates are thousandths of a USD per million tokens and the rows store them per million tokens. Where the API says a cache price is not priced separately, that bucket carries the input price.

- `z-ai/glm-5.3` (**GLM-5.3**), 1,000,000-token context window, text only.
- `z-ai/glm-5.3-flash` (**GLM 5.3 Flash**), 262,144-token context window, text only here (the API marks vision as unknown).

## Existing Projects

Presets are copied into a Project when it is created, so a new Project carries the group right away. An existing Project picks the rows up through **Add new models** on the models page, which also writes the group's endpoint and protocol.
