# 发给运行中 Agent 的录音能够送达

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2523](https://github.com/Prism-Shadow/penguin-harness/pull/2523), [#2451](https://github.com/Prism-Shadow/penguin-harness/pull/2451)

[English](2026-12-24-steer-with-audio.md)

Agent 运行时单独发送的录音，现在会随下一轮送达。此前它会在运行结束时退回输入框；如果之后又发了文字，录音会丢失。音频与其他消息中的一样，保存到 Session 的 scratchpad，并在消息里写明文件路径；不支持音频输入的模型得到的是这个路径。
