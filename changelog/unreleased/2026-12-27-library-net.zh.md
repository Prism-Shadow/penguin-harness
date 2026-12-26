# 抽取出站代理、NO_PROXY 策略、fetch 报错格式化与连通性探测到 library/net

- **Date:** 2026-12-27
- **Type:** refactor
- **Scope:** `library/net`, `server`, `library/http`, `library/platform`, `library/plugin`
- **PR:** [#2545](https://github.com/Prism-Shadow/penguin-harness/pull/2545)

[English](2026-12-27-library-net.md)

将进程级出站代理 dispatcher、本地优先 CIDR 与 `NO_PROXY` 策略、结构化 fetch 报错格式化以及无凭证模型厂商连通性探测抽取到独立的 L1 包 `@prismshadow/penguin-library-net`。

## 细节

- 新增仅依赖 `@prismshadow/penguin-core` 与 `undici` 的 `library/net`，提供 `./no-proxy`、`./proxy`、`./fetch-error`、`./proxy-probe` 子路径及根入口导出。
- 将 `Proxy` 与 `ProxySettings` 从 `library/http/src/host-ports.ts` 和 `packages/server/src/net/proxy.ts` 迁入 `library/net/src/proxy.ts`，保持 `packages/server/src/ifaces.json` 中 `Proxy` DI 接口身份不变，并将 `normalizeProxyUrl` 简化为仅接受由 `URL.parse` 解析且经 undici 校验的完整 `scheme://…` 代理 URL（移除无协议的裸 `host[:port]` 简写）。
- 将 `LOOPBACK_NO_PROXY`、`LOCAL_NETWORKS`、`mergedNoProxy`、`agentNoProxy` 与 `isLocalDestination` 迁入 `library/net/src/no-proxy.ts`（保留孤立 `*` 通配符），并将 `library/platform/src/agent-env.ts` 收敛为仅保留 `cliShimDir`。
- 将 `packages/server/src/net/fetch-error.ts` 与 `library/plugin/src/fetch-error.ts` 中重复的 `fetchFailureText` 合并到 `library/net/src/fetch-error.ts`，统一 `AggregateError` 与 `cause` 链遍历。
- 将模型厂商连通性探测从 `packages/server/src/services/proxy-probe.ts` 迁入 `library/net/src/proxy-probe.ts`，深冻结 `PROXY_PROBE_TARGETS`、在 `probeProxyReachability` 与 `probeProxyReachabilityOf` 中强制校验白名单并启用 `redirect: "manual"`，同时在 `library/setting/src/types.ts` 中重导出其 DTO 类型。
- 将 `packages/server/test/proxy.test.ts` 迁入 `library/net/test/proxy.test.ts`，并补充 `fetch-error` 与 `proxy-probe` 单元测试。
