# Extract outbound proxy, NO_PROXY policy, fetch error formatting, and reachability probe into library/net

- **Date:** 2026-12-27
- **Type:** refactor
- **Scope:** `library/net`, `server`, `library/http`, `library/platform`, `library/plugin`
- **PR:** [#2545](https://github.com/Prism-Shadow/penguin-harness/pull/2545)

[中文版](2026-12-27-library-net.zh.md)

Extracted the process-global outbound proxy dispatcher, local-first CIDR and `NO_PROXY` policy, structured fetch error formatting, and unauthenticated provider reachability probe into a dedicated L1 package `@prismshadow/penguin-library-net`.

## Details

- Added `library/net` depending only on `@prismshadow/penguin-core` and `undici`, exposing subpath entries `./no-proxy`, `./proxy`, `./fetch-error`, and `./proxy-probe` plus the root barrel.
- Moved `Proxy` and `ProxySettings` from `library/http/src/host-ports.ts` and `packages/server/src/net/proxy.ts` into `library/net/src/proxy.ts` while preserving the `Proxy` DI interface identity in `packages/server/src/ifaces.json`, and simplified `normalizeProxyUrl` to accept explicit `scheme://…` URLs parsed via `URL.parse` and validated by undici (removing the schemeless `host[:port]` shorthand).
- Moved `LOOPBACK_NO_PROXY`, `LOCAL_NETWORKS`, `mergedNoProxy`, `agentNoProxy`, and `isLocalDestination` into `library/net/src/no-proxy.ts` (preserving lone wildcard `*` entries) and narrowed `library/platform/src/agent-env.ts` to `cliShimDir`.
- Deduplicated `fetchFailureText` from `packages/server/src/net/fetch-error.ts` and `library/plugin/src/fetch-error.ts` into `library/net/src/fetch-error.ts`, unifying `AggregateError` and `cause` traversal.
- Moved the provider reachability probe from `packages/server/src/services/proxy-probe.ts` into `library/net/src/proxy-probe.ts` with deep-frozen `PROXY_PROBE_TARGETS`, allowlist validation in `probeProxyReachability` and `probeProxyReachabilityOf`, and `redirect: "manual"`, and re-exported its DTO types from `library/setting/src/types.ts`.
- Migrated `packages/server/test/proxy.test.ts` into `library/net/test/proxy.test.ts` and added unit tests for `fetch-error` and `proxy-probe`.
