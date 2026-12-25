# Model catalog: five OpenRouter rows retired, eight context windows corrected

- **Date:** 2026-12-16
- **Type:** fix
- **Scope:** `library/model`
- **PR:** [#2271](https://github.com/Prism-Shadow/penguin-harness/pull/2271)

[中文版](2026-12-16-openrouter-retire-context.zh.md)

OpenRouter's models API no longer lists five of the OpenRouter group's presets, and eight others had a context window the listing no longer reports. Both were read on 2026-12-16.

## Details

- `qwen/qwen3.8-max`, `stepfun/step-5-preview`, `tencent/hy4-preview`, `tencent/hy3` and `xiaomi/mimo-v2.5` are retired. New Projects no longer get them, and **Add new models** no longer adds them. Projects that already carry one keep it as it is. See [Backward compatibility](2026-12-16-backward-compatibility.md).
- Context windows now follow the listing's `context_length`. `deepseek/deepseek-v4-flash-0731`, `deepseek/deepseek-v4-flash`, `deepseek/deepseek-v4-pro`, `moonshotai/kimi-k3`, `stepfun/step-5`, `thinkingmachines/inkling` and `z-ai/glm-5.2` go to 1,048,576, and `qwen/qwen3.8-27b` goes to 1,024,000. A row a Project already stores keeps its own window.
