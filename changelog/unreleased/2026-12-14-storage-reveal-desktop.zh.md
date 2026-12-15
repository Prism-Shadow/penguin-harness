# 存储空间：桌面应用的窗口里出现「在文件夹中显示」

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `plugins`, `ui-gallery`, `docs`
- **PR:** [#2235](https://github.com/Prism-Shadow/penguin-harness/pull/2235)
- **Breaking:** yes — `GET /api/me/storage` 与 `POST /api/me/storage/refresh` 的应答不再带 `reveal`

[English](2026-12-14-storage-reveal-desktop.md)

设置 › 存储空间在桌面应用自己的窗口里从不显示「在文件夹中显示」。页面此前从用量应答的 `reveal` 判断能否显示文件夹，而用量读取走 API socket，socket 把每个请求都按密码会话处理，因此这个值在那里始终为 false。页面现在从经 HTTP 应答的 `/api/me` 读取窗口的会话类型，为 `desktop` 时显示按钮。用量应答不再带 `reveal`。`POST /api/me/storage/reveal` 不变：它经 HTTP 发送，对其他会话仍返回 `403` `desktop_shell_only`。

## 兼容性

此前从用量应答读取 `reveal` 的客户端改为请求 `GET /api/me`：`sessionVia` 为 `desktop` 时调用者可以显示文件夹。
