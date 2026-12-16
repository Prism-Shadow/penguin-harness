# Model catalog: drifted OpenRouter and TokenDance prices re-read

- **Date:** 2026-12-16
- **Type:** fix
- **Scope:** `library/model`
- **PR:** [#2265](https://github.com/Prism-Shadow/penguin-harness/pull/2265)

[中文版](2026-12-16-catalog-price-refresh.zh.md)

Seventeen OpenRouter presets and the TokenDance `ling-3.1-flash` preset now carry the prices their gateways bill on 2026-12-16. Each row's comment names its source. A preset's price seeds the model row when it is added, so rows already in a Project keep their prices until edited in the model dialog.

## Details

- OpenRouter: the 15 rows whose price had drifted were re-read from the models API and the per-model endpoints API. The row records what the endpoint quoted by the models API bills. These rows are `deepseek/deepseek-v4.1-flash`, `-v4.1-flash-1017`, `-v4-flash-0731`, `-v4-flash`, `-v4-flash-vision-exp`, `-v4-pro-0813` and `-v4-pro`, plus `moonshotai/kimi-k3` and `kimi-k2.6`, `qwen/qwen3.8-27b` and `qwen3.6-35b-a3b`, `thinkingmachines/inkling`, and `z-ai/glm-5.3`, `glm-5.3-flash` and `glm-5.2`.
- OpenRouter promotions that have ended: `openai/gpt-5.6-sol` is back at its $5 / $30 list, and `google/gemini-4-argon` no longer carries its 50% launch discount.
- The OpenRouter `deepseek-v4.1-flash` and `-1017` rows no longer declare DeepSeek's off-peak schedule. DeepSeek's own endpoint, which billed it, is no longer listed for them.
- TokenDance `ling-3.1-flash` records its CNY 0.4 / 2 / 6 (cache hit / input / output) reference list with a 75% discount, so it bills 0.1 / 0.5 / 1.5 as the TokenDance portal does.
