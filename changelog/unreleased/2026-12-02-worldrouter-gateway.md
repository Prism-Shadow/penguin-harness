# WorldRouter gateway group

- **Date:** 2026-12-02
- **Type:** feature
- **Scope:** `model-catalog`, `ui`, `docs`
- **PR:** [#2023](https://github.com/Prism-Shadow/penguin-harness/pull/2023)

[中文版](2026-12-02-worldrouter-gateway.zh.md)

[WorldRouter](https://router.worldclaw.ai) joined the built-in groups as a gateway that serves one API key over two protocols. As in the OpenCode Go group, each row pins its own protocol: the Claude rows use MMSP's Anthropic Messages client at `https://inference-api.worldrouter.ai`, and the other rows use its Chat Completions client at the preset base URL `https://inference-api.worldrouter.ai/v1`. The group needed no new client. Like every gateway group, it records the `OPENAI_*` pair and never falls back to it, so a WorldRouter row needs a key of its own or the group's. Wherever provider logos appear, the group shows the mark from WorldRouter's site logo.

## Rows

Context windows and default-route prices were read from the public model pages (`https://router.worldclaw.ai/models/<id>`, 100 credits = 1 USD) on 2026-12-02 and stored in USD per million tokens. The Claude rows use the `:value-lite` route suffix (the gateway's 0.55x route for the same model) and that route's prices. The DeepSeek rows carry the peak price and `DEEPSEEK_OFF_PEAK`, which matches the gateway's published half-price hours.

- `claude-opus-5-5:value-lite` (**Claude Opus 5.5**), Anthropic Messages, 1,000,000-token context window, image input.
- `claude-sonnet-4-6:value-lite` (**Claude Sonnet 4.6**), Anthropic Messages, 1,000,000-token context window, image input.
- `deepseek-v4-flash` (**DeepSeek V4 Flash**), Chat Completions, 1,000,000-token context window, text only.
- `deepseek-v4-pro` (**DeepSeek V4 Pro**), Chat Completions, 1,000,000-token context window, text only.
- `glm-5.3` (**GLM-5.3**), Chat Completions, 1,000,000-token context window, text only.
- `kimi-k3` (**Kimi K3**), Chat Completions, 1,000,000-token context window, text only.

## Existing Projects

Presets are copied into a Project when it is created, so a new Project carries the group right away. An existing Project picks the rows up through **Add new models** on the models page, which also writes each row's endpoint and protocol.
