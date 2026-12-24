# 生成视频前检查参数

- **Date:** 2026-12-16
- **Type:** fix
- **Scope:** `multimodal-tools`
- **PR:** [#2291](https://github.com/Prism-Shadow/penguin-harness/pull/2291)

[English](2026-12-16-video-options.md)

`penguin tools list` 增加了绑定视频模型已知的画幅、分辨率和时长范围。`--json` 在 `videoOptions` 字段中返回这些信息。视频命令帮助与多模态 Skill 说明了如何单独选择视频画幅，不必沿用参考图比例。

CLI 与 HTTP 路由在创建任务前一次列出不支持的参数。用 Gemini Omni 1.2 Flash 请求 `3:4` 视频时，会提示竖屏可用 `9:16`，横屏可用 `16:9`。DashScope 视频和图片生成仍可使用 `3:4`。
