# MiniMax M4, GLM-5.4, Qwen 4 35B A3B and Gemini Nano Banana 3

- **Date:** 2026-12-09
- **Type:** feature
- **Scope:** `model-catalog`, `docs`
- **PR:** [#2095](https://github.com/Prism-Shadow/penguin-harness/pull/2095)

[中文版](2026-12-09-minimax-m4-glm-5-4-qwen4-nano-banana-3.zh.md)

Added eight presets. New Projects include them; in an existing Project, **Add new models** in the model library adds them and keeps the current connections.

## New presets

- MiniMax M4: `MiniMax-M4` in the MiniMax group, `minimax/minimax-m4` in OpenRouter and `minimax-m4` in TokenDance, with a 1,000,000-token context window and image input. The TokenDance row runs on MiniMax's own client at the gateway's base URL.
- GLM-5.4: `glm-5.4` in the Z.AI group and `z-ai/glm-5.4` in OpenRouter, with image input, beside the TokenDance row added earlier.
- Qwen 4 35B A3B: `qwen/qwen4-35b-a3b` in OpenRouter, with a 1,048,576-token context window and image input.
- Gemini Nano Banana 3: the image models `gemini-nano-banana-3` in the Google group and `google/gemini-nano-banana-3` in OpenRouter, at Nano Banana 2.1's rates.

## Fast mode

MiniMax M3.1 Flash and M4 no longer offer the **Fast mode** switch on MiniMax's client: neither has a priority tier, and MMSP refuses fast mode for them.

## Docs

The models page lists the new presets and documents the thinking levels MiniMax M3.1 Flash, M4, GLM-5.3 and GLM-5.4 accept.
