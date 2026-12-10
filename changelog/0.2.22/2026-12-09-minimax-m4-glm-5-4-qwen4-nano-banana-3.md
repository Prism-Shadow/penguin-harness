# GPT-6.2, MiniMax M4, GLM-5.4, Step 5, Qwen 4 35B A3B and Gemini Nano Banana 3

- **Date:** 2026-12-09
- **Type:** feature
- **Scope:** `model-catalog`, `docs`
- **PR:** [#2095](https://github.com/Prism-Shadow/penguin-harness/pull/2095)

[中文版](2026-12-09-minimax-m4-glm-5-4-qwen4-nano-banana-3.zh.md)

Added sixteen presets. New Projects include them; in an existing Project, **Add new models** in the model library adds them and keeps the current connections.

## New presets

- GPT-6.2 Astra and GPT-6.2 Sol: `gpt-6.2-astra` and `gpt-6.2-sol` in the OpenAI group and `openai/gpt-6.2-astra` and `openai/gpt-6.2-sol` in OpenRouter, with a 1,050,000-token context window and image input, at OpenAI's list prices.
- MiniMax M4: `MiniMax-M4` in the MiniMax group, `minimax/minimax-m4` in OpenRouter and `minimax-m4` in TokenDance, with a 1,000,000-token context window and image input. The TokenDance row runs on MiniMax's own client at the gateway's base URL.
- GLM-5.4: `glm-5.4` in the Z.AI group and `z-ai/glm-5.4` in OpenRouter, with image input, beside the TokenDance row added earlier.
- Qwen pay-as-you-go: `glm-5.4`, `MiniMax/MiniMax-M4` and `stepfun/step-5`, each with a 1,000,000-token context window and image input, on the group's Chat Completions client.
- Step 5: `stepfun/step-5` in OpenRouter, with a 1,000,000-token context window and image input, on the Responses client.
- Qwen 4 35B A3B: `qwen/qwen4-35b-a3b` in OpenRouter, with a 1,048,576-token context window and image input.
- Gemini Nano Banana 3: the image models `gemini-nano-banana-3` in the Google group and `google/gemini-nano-banana-3` in OpenRouter, at Nano Banana 2.1's rates.

## TokenDance protocols

TokenDance presets that the gateway also serves on a protocol carrying the thinking level now pin that client at the gateway's base URL, as MMSP's registry does:

- `zai-official`: `glm-5.2`, `glm-5.3`, `glm-5.3-flash`, `glm-5.3-flashx`, `glm-5.4`.
- `moonshot-official`: `kimi-k3`, `kimi-k3.1-pro`.
- `deepseek-official`: `deepseek-v4.1-flash`, `deepseek-v4-flash-0731`.
- `openai-responses`: `qwen4-max`, `qwen3.8-max`, `qwen3.8-flash`, `mimo-v2.6-pro`, `mimo-v2.6-flash`, `mimo-v2.6-ultraspeed`, `seed-2.1-pro`, `seed-2.1-turbo`, `step-5-preview`, `hy4-flash`, `hy4-preview`.
- `ant-messages`: `deepseek-v4.1-flash-1017`, `ling-3.1-flash`.

`deepseek-v4-pro-0813`, `ling-3.0-flash`, `dots-3-note-preview` and `seed-evolving` keep Chat Completions, as do models added by hand. Existing Projects keep the connections they store; **Restore defaults** applies the new pins.

## Fast mode

MiniMax M3.1 Flash and M4 no longer offer the **Fast mode** switch on MiniMax's client: neither has a priority tier, and MMSP refuses fast mode for them.

## MMSP 0.5.13

`@prismshadow/mmsp` moved to ^0.5.13, which serves the new models: Gemini Nano Banana 3 reports image output for the image tools, Z.AI's `glm-5.4` accepts images, and MiniMax M4 refuses fast mode and `tool_choice: "none"`.

## Docs

The models page lists the new presets and documents the thinking levels GPT-6 Astra, GPT-6.1 Sol, GPT-6.2 Astra and Sol, MiniMax M3.1 Flash, M4, GLM-5.3 and GLM-5.4 accept.
