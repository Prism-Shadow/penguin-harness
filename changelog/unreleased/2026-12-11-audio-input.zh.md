# 聊天输入框支持上传录音和音频文件

- **Date:** 2026-12-11
- **Type:** feature
- **Scope:** `core`, `server`, `web`, `amsp`, `model-catalog`
- **PR:** [#2169](https://github.com/Prism-Shadow/penguin-harness/pull/2169)

[English](2026-12-11-audio-input.md)

输入框可以录音或附加 WAV 和 MP3 音频。支持音频输入的模型可以直接听取录音，其他模型收到文件附件。

## 模型

- 新增模型时可分别设置视觉和音频输入，也可发送样本检测，检测可能产生费用。已有模型只显示能力标签。未指定音频能力时，模型库根据实际服务地址、协议和模型 ID 自动判断。
- Penguin Go 预置端点的 Gemini 模型采用 Gemini API 同 ID 条目的输入和输出模态。
- 新建 Agent 默认每次请求最多输出 32000 个 Token。升级应用时保留已有 Agent 的设置。
- 新建项目或补入预置模型时，Gemini 对话模型的单次输出上限设为 64000 个 Token。通过 Penguin Go 默认端点补入时，若平台规定了更低的上限，则以平台为准。

## 输入框

- 「+」菜单在「上传文件」下方新增「上传录音」。录音期间，工具条显示取消按钮、已录时长与音量条，点发送按钮旁的对勾结束录音，按 Esc 取消。录音为 16 kHz 单声道 16 位 WAV，文件名 `recording-<时分秒>.wav`，录满 10 分钟自动停止。模型不支持音频输入时，该项禁用并显示「当前模型不支持音频输入」。
- 模型支持音频输入时，经上传文件、拖放或粘贴加入的不超过 20MB 的 WAV 与 MP3 文件以音频图块暂存（播放按钮、名称、格式、大小与时长、移除按钮），排在图片之后、文件之前。音频可以像图片一样随目标的第一条消息发送。
- 模型不支持音频输入时，音频文件作为文件附件，图块上方给出一行说明。
- 发出的消息中，wav、mp3、m4a、aac、ogg、oga、flac 与 webm 文件的文件图块带播放按钮。`GET /api/sessions/:id/scratchpad/<文件名>` 以音频 MIME 类型内联提供这些类型。

## Session 与 Trace

- 不论模型是否支持音频，core Session 都把每段用户音频写入 Session scratchpad（`upload-<8hex>.wav|mp3`），并在用户文本末尾追加 `[attached file: <路径>]` 行。模型支持音频输入时，`inline_data` 记录紧跟该文本，`data` 为 `penguin-file:<文件名>`；`GenerativeModel` 在组装请求时读取并编码该文件。

## API

- Server API：任务输入新增 `{ type: "audio"; dataUrl }`（base64 的 `data:audio/wav` 或 `data:audio/mpeg`；`audio/x-wav`、`audio/wave`、`audio/vnd.wave` 与 `audio/mp3` 作为别名接受；至多 20MB，超出返回 413 `audio_too_large`；计入单条消息的附件合计上限）。插话请求新增 `audio?: string[]`，后续 Task 与插话的撤回响应新增 `audio?: string[]`。
- Agent API：`runs` 与会话 `tasks` 的输入新增 `{ type: "inline_data"; data; mime_type: "audio/wav" | "audio/mpeg" }`，base64，至多 20MB，别名规则相同。模型不支持音频输入时同样接受，音频只作为文件保留；`penguin-file:` 形式的值返回 400。运行的输入按文本、图片、音频的顺序记录。
- Agent API 的每次读取与流上的每一帧中，按引用保存的用户音频记录以 `data: ""` 发出，文件由消息文本中的 `[attached file: …]` 行指明。
