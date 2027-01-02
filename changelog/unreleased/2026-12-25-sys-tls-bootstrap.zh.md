# 新增 TLS 1.3 引导、监听层预鉴权门禁与 MCP over stdio 生命周期控制

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `library/sys`, `server`, `cli`
- **PR:** [#2094](https://github.com/Prism-Shadow/penguin-harness/pull/2094)

[English](2026-12-25-sys-tls-bootstrap.md)

在 `@prismshadow/penguin-library-sys/bootstrap` 中新增纯 Node 的 TLS 1.3 + 后量子密钥交换引导校验与闭包作用域预鉴权器；在 `@prismshadow/penguin-server` 中接入 `--bootstrap-stdin` HTTPS 监听、监听边界 HTTP/WebSocket 失败闭合预鉴权及 bind 即回传的 Node IPC 通知；并在 `@prismshadow/penguin-cli` 中基于 `@modelcontextprotocol/server` 新增 `penguin server stdio`（MCP over stdio），提供可扩展的零轮询后台拉起、状态查询与停止能力。

## 细节

- 新增 `@prismshadow/penguin-library-sys/bootstrap`（零框架依赖），提供一次性 `stdin` 凭证读取、ECDSA P-384 / ML-DSA-65 证书白名单校验、TLS 1.3 后量子混合密钥交换配置，以及闭包作用域预鉴权器（拒绝任意 `Origin`、校验 `Host` 白名单、恒定时间比对 `X-Penguin-Bootstrap` 传输令牌）。
- 在 `packages/server/src/hmr/listener.ts` 接入可选 TLS 1.3 监听与 HTTP / WebSocket `upgrade` 失败闭合预鉴权，在 `packages/server/src/index.ts` 惰性解析 `--bootstrap-stdin` 并在 `bindServer` 完成后立即通过 Node IPC 上报 `{ pid, port, tls }`，在 `packages/server/src/boot.ts` 输出对应的 `https://` 监听地址。
- 在 `packages/cli` 中新增 `penguin server --bootstrap-stdin` 与 `penguin server stdio`（复用仓内 `@modelcontextprotocol/server` 的 `McpServer` + `StdioServerTransport`），暴露 `server_start`（匿名 `stdin` 管道传凭证 + detached 后台拉起 + IPC 即时返回）、`server_status` 与 `server_stop`。
