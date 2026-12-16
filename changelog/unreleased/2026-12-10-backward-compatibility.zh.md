# 向后兼容：2026-12-10

- **Date:** 2026-12-10
- **Type:** refactor, process
- **Scope:** `server`, `desktop`, `core`, `trace`, `web`
- **PR:** [#2137](https://github.com/Prism-Shadow/penguin-harness/pull/2137), [#2134](https://github.com/Prism-Shadow/penguin-harness/pull/2134)
- **Issue:** [#2126](https://github.com/Prism-Shadow/penguin-harness/issues/2126)

[English](2026-12-10-backward-compatibility.md)

## 移除桌面模式

移除桌面模式（[该改动](2026-12-10-desktop-plain-client.zh.md)）保留了三处垫片，使不同时期热推送的平台与已安装的层仍能一起启动。磁盘上的内容不变：`server.lock`、会话行与配置文件的格式都不变，用户无需任何操作。

### 垫片

| 旧形态 | 保留了什么 | 生效范围 | 移除时机 |
| --- | --- | --- | --- |
| 本改动之前推送的平台运行在新层上 | `config.desktopToken` 仍列在热更新握手里（恒为 `null`），`platform.desktop` 仍然登记（为 `null`），这样的平台照常通过握手、按普通服务端运行：没有桌面链路，其桌面路由的表现与没有应用连接时相同 | 本版本起的层 | 1.0 |
| 新平台运行在旧层上 | 缺少 `platform.desktopLink` 时平台退回读取 `platform.desktop`，中继查找端口（`shellPortOf`）时退回 `process.parentPort`，旧版桌面应用的服务端因此保有中继 | 本版本起的平台 | 1.0 |
| 以桌面 token 作为接受自身来源的开关 | 早于 `PENGUIN_ACCEPT_OWN_ORIGIN` 的层不发布 `acceptOwnOrigin`，平台照旧由 `desktopToken` 推出它 | 本版本起的平台 | 随 Penguin Remote 过渡期结束（0.3.0） |

## 用户图片为内联 `data:` URL 的 Trace

### 兼容的旧形态

[#2134](https://github.com/Prism-Shadow/penguin-harness/pull/2134) 之前写下的 Trace：支持图片的模型上，用户 `image_url` 记录以 base64 `data:` URL 携带图片，文本中没有 `[attached image: …]` 行。这样的 Trace 照旧可用：`GenerativeModel` 原样发送 data URL，恢复后的 Session 请求字节不变；`trace-image` 解码该记录，分窗历史页照常引用它；对话页因文本中没有路径行，画出记录中的图片。不迁移、不改写，旧记录在磁盘上保持内联。

### 生效范围

`GenerativeModel` 的图片组装（`packages/core/src/llm/generative-model.ts`）、`trace-image` 的解码（`library/trace/src/trace-images.ts`，机器上会话的中心服务端副本也用它），以及对话页的图片行（`library/session/src/web/chat/message-item.tsx`：文本没有注明图片时才画记录中的图片）。

### 用户是否需要操作

不需要。把存量 Trace 的内联图片抽出到 scratchpad 的一次性改写没有做，需要所有者决定。

### 何时可以移除

最早 1.0（兼容代码保留到下一个大版本），且须在受支持的 Trace 都不再含内联用户图片之后，例如做过上述迁移。移除时去掉三处读取方的内联分支即可；工具输出的图片仍是内联的，解码的工具输出分支保留。
