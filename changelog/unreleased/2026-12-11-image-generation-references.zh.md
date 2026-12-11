# 图像与视频生成支持参考图

- **Date:** 2026-12-11
- **Type:** feature
- **Scope:** `plugins/multimodal-tools`, `library/model`
- **PR:** [#2161](https://github.com/Prism-Shadow/penguin-harness/pull/2161)

[English](2026-12-11-image-generation-references.md)

Agent 或在图像工作室里的用户，可以要求以已有图片为参考生成新图；Agent 还可以据此生成视频。

- **`penguin tools t2i`** 可带至多 8 张参考图：`--ref <文件>`（与 `--image` 一样由终端读取发送）与 `--ref-url <http(s) 地址>`，均可重复。它们在图像请求中排在提示词之后，文件在前，各按给出的顺序，由 MMSP 0.6.0 送到各提供方自己的字段。参考图的 Token 记为图像输入，按模型的图像输入价计费。
- **`penguin tools t2v`** 接受同样的 `--ref` 与 `--ref-url`，上限与校验相同；在 Gemini Omni 上，图片随视频请求的消息排在提示词之后发送。
- **发送前的校验。** 文件按字节内容须为 PNG、JPEG、GIF 或 WebP，且不超过 20 MiB；第 9 张参考图、非 http(s) 或带凭据的地址一律拒绝。模型行标为不支持图片输入的模型以 `references_unsupported` 拒绝参考图，并说明可以怎么做（去掉参考图生成、为该模型开启图片输入，或改绑能读图的模型）；同一模型仍可只凭提示词生成。
- **HTTP。** `POST …/multimodal-tools/t2i/run` 与 `…/t2v/run` 接受 `references: [{ data, mimeType } | { url }]`。
- **图像工作室。** 创作表单新增「参考图」一行：至多 8 张，以缩略图显示，各带移除按钮；绑定的图像模型不接受图片时不可添加。工作室把参考图随创作存在自己的数据目录，告诉 Agent 逐张以 `--ref` 传入，从历史记录重新打开创作时一并带回。
- **技能。** `multimodal-tools` 技能介绍了图像与视频的这个选项，并要求 Agent 在用户发来图片时传入 `[attached image: <路径>]` 行给出的路径。
- **内置模型目录。** OpenRouter 的 Nano Banana 3 与 2.1、Seedream 5.0 Flash，以及 OpenAI 的 GPT Image 2.5 Flare，按 MMSP 的登记标为支持图片输入。已有项目连同 Seedream 5.5 一起一次性迁移，见[向后兼容](2026-12-11-backward-compatibility.zh.md)。
