# 在 library/sys 中新增 TLS 1.3 引导与 /api/v1/sys/* 控制模块

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `library/sys`, `server`
- **PR:** [#2094](https://github.com/Prism-Shadow/penguin-harness/pull/2094)

[English](2026-12-25-sys-tls-control-module.md)

在 `@prismshadow/penguin-library-sys` 中新增纯 Node 的 TLS 1.3 引导校验与 `/api/v1/sys/*` HTTP/WebSocket 控制模块（`SysControlModule`），并在 `@prismshadow/penguin-server` 中接入 `--bootstrap-stdin` / `--bare` 单端口 TLS 监听与原地升级，经由 `HttpModule.routes` 与 `HttpModule.upgrades` 槽位挂载。

## 细节

- 新增 `@prismshadow/penguin-library-sys/bootstrap`，提供一次性 `stdin` 凭证读取、ECDSA P-384 / ML-DSA-65 证书白名单校验、TLS 1.3 后量子混合密钥交换配置，以及闭包作用域预鉴权器（拒绝任意 `Origin`、校验 `Host` 白名单、恒定时间比对 Bearer 令牌）。
- 新增 `@prismshadow/penguin-library-sys/control`，声明 `SysControl` 契约与 `SysControlModule`，分别向 `HttpModule.routes`（`origin: "own"`）贡献 `/api/v1/sys` 路由（`GET /health`、`POST /promote`），向 `HttpModule.upgrades` 贡献 WebSocket 端点（基于 Kubernetes `v5.channel.k8s.io` 的 `WS /spawn` 与回环 TCP 转发 `WS /forward`）。
- 在 `packages/server/src/hmr/listener.ts` 接入可选 TLS 1.3 监听，在 `packages/server/src/index.ts` 惰性解析 `--bootstrap-stdin` / `--bare`，在 `packages/server/src/platform.ts` 挂载 `RuntimeSysControl` 与 `SysControlModule`，并在 `packages/server/src/boot.ts` 实现单次飞行（single-flight）的 `--bare` 原地升级至完整模式。
