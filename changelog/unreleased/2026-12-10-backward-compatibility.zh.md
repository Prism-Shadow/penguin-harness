# 向后兼容：用户图片为内联 `data:` URL 的 Trace

- **Date:** 2026-12-10
- **Type:** process
- **Scope:** `core`, `trace`, `web`
- **PR:** [#2134](https://github.com/Prism-Shadow/penguin-harness/pull/2134)

[English](2026-12-10-backward-compatibility.md)

## 兼容的旧形态

[#2134](https://github.com/Prism-Shadow/penguin-harness/pull/2134) 之前写下的 Trace：支持图片的模型上，用户 `image_url` 记录以 base64 `data:` URL 携带图片，文本中没有 `[attached image: …]` 行。这样的 Trace 照旧可用：`GenerativeModel` 原样发送 data URL，恢复后的 Session 请求字节不变；`trace-image` 解码该记录，分窗历史页照常引用它；对话页因文本中没有路径行，画出记录中的图片。不迁移、不改写，旧记录在磁盘上保持内联。

## 生效范围

`GenerativeModel` 的图片组装（`packages/core/src/llm/generative-model.ts`）、`trace-image` 的解码（`library/trace/src/trace-images.ts`，机器上会话的中心服务端副本也用它），以及对话页的图片行（`library/session/src/web/chat/message-item.tsx`：文本没有注明图片时才画记录中的图片）。

## 用户是否需要操作

不需要。把存量 Trace 的内联图片抽出到 scratchpad 的一次性改写没有做，需要所有者决定。

## 何时可以移除

最早 1.0（兼容代码保留到下一个大版本），且须在受支持的 Trace 都不再含内联用户图片之后，例如做过上述迁移。移除时去掉三处读取方的内联分支即可；工具输出的图片仍是内联的，解码的工具输出分支保留。
