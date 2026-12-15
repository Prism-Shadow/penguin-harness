# 按模态统计用量与定价

- **Date:** 2026-12-09
- **Type:** feature
- **Scope:** `amsp`, `core`, `server`, `web`, `docs`, `landing`
- **PR:** [#2105](https://github.com/Prism-Shadow/penguin-harness/pull/2105)
- **Breaking:** yes — the events a ProjectModelRequests stream yields carry MMSP 0.6.0's usage by modality

[English](2026-12-09-modality-usage.md)

用量与费用现在区分文本、图像、视频、音频和按次计费的工具调用，跟随 MMSP 0.6.0 把每一档用量按模态细分。

- **用量记录。** AMSP `TokenCounts` 新增可选字段 `modalities`：`cache_read`、`cache_write`、`output` 三项各自细分为 `text`、`image`、`video`、`audio` 四种 Token，以及 `tool`，即按次计费的工具调用次数（联网搜索、抓取；只出现在输出里）。三项的值仍是 Token 之和，`total` 是三者之和，不认识细分的读取方读到的与从前一样。全部是文本的记录不带 `modalities`，与从前逐字节相同。用量数据库在新列 `usage_records.modalities` 里保存细分。
- **价格。** 模型条目的 `[models.pricing]` 保留三个标量作为文本价，新增可选的 `[models.pricing.image]`、`.video`、`.audio` 子表（同样三个键），以及 `[models.pricing.tool]` 的 `output`，即每次计费调用的美元价。没有单独定价的模态按文本价计费；没有定价的工具调用不计费。费用按 MMSP 的公式计算：各模态的 Token 按各自的每百万价格计，再加上每次调用的按次价格。促销和 DeepSeek 空闲时段对价格表里的每一项按同样比例扣减。
- **内置目录。** 图像、语音、转写、视频和搜索类条目按 MMSP 注册表的模态价格定价：Nano Banana 与 Gemini 图像模型按图像输出计价，TTS 模型按音频输出，转写模型按音频输入，GPT Image 两者都有，Seedream 按图像 Token（OpenRouter 的 Seedream 5.5 另按发送的每张参考图计价，并标为可读图），DeepSeek 与 TokenDance 的搜索、抓取工具按次计价。Project 里仍是上一版目录价格的内置条目，会在应用启动时一次性改为新价格，见 [2026-12-09-backward-compatibility.zh.md](2026-12-09-backward-compatibility.zh.md)。
- **Penguin Go。** 授权与同步模型把平台下发的整张价格表写进它列出的条目：文本价，以及平台给出的图像、视频、音频与按次价格，替换条目原有的价格表。促销对表里的每一项按同样比例扣减。在平台下发模态价之前，平台只给出文本价的模型保留条目自己的模态价格（临时，见向后兼容条目）。
- **插件。** `ProjectModelRequestEnd`，即插件 ProjectModelRequest 的结束报告，`usage` 仍是每档一个数（该档的 Token 之和，按次计费的工具调用不算在内），另新增 `usageByModality`，即 MMSP 按模态细分的用量，宿主按它落库。
- **模型库页面。** 卡片显示文本价；某项文本价为 0 而某个模态有价格时，显示该模态的价格并加短标签，悬停价格列出全部模态价格。模型弹窗在**按模态定价**下编辑它们，条目已有这类价格时自动展开。
- **实时估算。** 工具栏的费用标签和每个 Task 的页脚按与服务端相同的方式为细分计价。
- **MMSP 0.6.0 新客户端。** MMSP 新增的 `dashscope-video` 客户端（DashScope 视频合成）有了对应的协议路径，用它的模型只在视频生成中可选。
- **MMSP 0.6.1。** Harness 依赖 MMSP 0.6.1。它的 `mmsp` 客户端会把仍运行 MMSP 0.5 的服务端（Penguin Go）按档发来的数字自行读作文本 Token，事件与错误信封中都是如此，Harness 不再自己读取。

## 兼容性

插件从 ProjectModelRequests 流里读到的事件是 MMSP 的：MMSP 0.6.0 起，stop 事件 `usage_metadata` 的各档是 `ModalityCounts` 对象而不再是数字。把它们当数字读取的插件改读 `ProjectModelRequestEnd.usage`，或用 MMSP 的 `sumModalityCounts` 把一档相加。旧的 Trace、用量行和价格表照旧读取，见 [2026-12-09-backward-compatibility.zh.md](2026-12-09-backward-compatibility.zh.md)。
