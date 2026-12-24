# Check video settings before generation

- **Date:** 2026-12-16
- **Type:** fix
- **Scope:** `multimodal-tools`
- **PR:** [#2291](https://github.com/Prism-Shadow/penguin-harness/pull/2291)

[中文版](2026-12-16-video-options.zh.md)

`penguin tools list` gained the bound video model’s known aspect ratios, resolutions and duration range. The `--json` output includes them in `videoOptions`. The video command’s help and the multimodal Skill now show how to choose a video format independently of the reference image.

The CLI and HTTP route now report invalid settings together before starting a run. For example, a request for a `3:4` video on Gemini Omni 1.2 Flash offers `9:16` for portrait and `16:9` for landscape. DashScope video and image generation kept their `3:4` option.
