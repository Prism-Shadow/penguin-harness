# 发送的录音立即显示为已保存的文件

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `core`, `session`, `platform`

[English](2026-12-29-recording-shown-as-saved.md)

录音现在会在运行开始之前保存到 Session 的 scratchpad。各个页面从一开始就以已保存的文件显示这条消息，与 Trace 中的形式一致，录音的字节也不再发送给页面。

## 细节

- `@prismshadow/penguin-core` 的 `Session.saveAudioInput` 保存输入中的音频片段。把结果交给 `run` 时不会重复保存。
