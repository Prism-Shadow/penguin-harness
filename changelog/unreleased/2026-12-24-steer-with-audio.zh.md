# 发给运行中 Agent 的录音能够送达

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2523](https://github.com/Prism-Shadow/penguin-harness/pull/2523), [#2451](https://github.com/Prism-Shadow/penguin-harness/pull/2451)

[English](2026-12-24-steer-with-audio.md)

- Agent 运行时单独发送的录音，现在会随下一轮送达。此前它会一直等到运行结束，再退回输入框；如果之后又发了文字，录音会丢失，而已经送达的文字反而被退回。
- 这样发送的音频与其他消息一样，保存到 Session 的 scratchpad，并在消息里写明文件路径。Trace 不再包含音频数据；不支持音频输入的模型得到的是文件路径，而不是音频本身。
