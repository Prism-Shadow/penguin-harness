# 对话输入支持音频：模型级音频输入开关，音频存入 Session scratchpad

- **Date:** 2026-12-11
- **Type:** feature
- **Scope:** `core`, `server`, `web`, `amsp`, `model-catalog`
- **PR:** [#2169](https://github.com/Prism-Shadow/penguin-harness/pull/2169)

[English](2026-12-11-audio-input.md)

模型现在可以接收对话输入中的音频。每个模型新增**音频输入**开关；开启后，输入框附加或录制的 WAV 与 MP3 音频作为音频发给模型。关闭时，音频文件与此前一样作为普通文件附件。

## 模型

- 模型弹窗在**支持视觉**与**快速模式**旁新增**音频输入**开关，所有模型（包括预置模型）都有，关闭后音频作为文件交给 Agent。开启后，模型卡片与模型选择器显示**音频**标签。
- Project 配置以 `audio = true` 保存，只持久化 `true`。
- 目录为能接收音频的对话条目标注 `supportsAudio`：OpenAI 与 OpenRouter 中的 GPT-6.3 Astra，以及 Google、Penguin Go 和 OpenCode Go 中支持音频的 Gemini 对话模型。Penguin Go 的 Gemini 输入和输出模态与 Gemini API 的同 ID 条目一致。新建 Project 和 Penguin Go 授权或同步时补入的预置条目默认开启音频输入。已有条目的开关保持不变。
- 新建项目或补入预置模型时，Gemini 对话模型的单次输出上限设为 64000 个 Token。通过 Penguin Go 默认端点补入时，若平台规定了更低的上限，则以平台为准。

## 输入框

- 「+」菜单在「上传文件」下方新增「上传录音」。录音期间，工具条显示取消按钮、已录时长与音量条，点发送按钮旁的对勾结束录音，按 Esc 取消。录音为 16 kHz 单声道 16 位 WAV，文件名 `recording-<时分秒>.wav`，录满 10 分钟自动停止。模型的音频输入关闭时，该项禁用并显示「模型配置中未开启音频输入」。
- 模型开启音频输入时，经上传文件、拖放或粘贴加入的不超过 20MB 的 WAV 与 MP3 文件以音频图块暂存（播放按钮、名称、格式、大小与时长、移除按钮），排在图片之后、文件之前。音频可以像图片一样随目标的第一条消息发送。
- 模型的音频输入关闭时，音频文件作为文件附件，图块上方给出一行说明。
- 发出的消息中，wav、mp3、m4a、aac、ogg、oga、flac 与 webm 文件的文件图块带播放按钮。`GET /api/sessions/:id/scratchpad/<文件名>` 以音频 MIME 类型内联提供这些类型。

## Session 与 Trace

- 不论模型是否支持音频，core Session 都把每段用户音频写入 Session scratchpad（`upload-<8hex>.wav|mp3`），并在用户文本末尾追加 `[attached file: <路径>]` 行。模型开启音频输入时，`inline_data` 记录紧跟该文本，`data` 为 `penguin-file:<文件名>`；`GenerativeModel` 在组装请求时读取并编码该文件。

## API

- Server API：任务输入新增 `{ type: "audio"; dataUrl }`（base64 的 `data:audio/wav` 或 `data:audio/mpeg`；`audio/x-wav`、`audio/wave`、`audio/vnd.wave` 与 `audio/mp3` 作为别名接受；至多 20MB，超出返回 413 `audio_too_large`；计入单条消息的附件合计上限）。插话请求新增 `audio?: string[]`，后续 Task 与插话的撤回响应新增 `audio?: string[]`。
- Agent API：`runs` 与会话 `tasks` 的输入新增 `{ type: "inline_data"; data; mime_type: "audio/wav" | "audio/mpeg" }`，base64，至多 20MB，别名规则相同。模型不支持音频输入时同样接受，音频只作为文件保留；`penguin-file:` 形式的值返回 400。运行的输入按文本、图片、音频的顺序记录。
- Agent API 的每次读取与流上的每一帧中，按引用保存的用户音频记录以 `data: ""` 发出，文件由消息文本中的 `[attached file: …]` 行指明。
