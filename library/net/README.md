# @prismshadow/penguin-library-net

L1 outbound networking library for PenguinHarness: process-global HTTP/HTTPS/SOCKS5 proxy dispatch, local-first CIDR bypass, `NO_PROXY` policy helpers, structured fetch error formatting, and unauthenticated provider reachability probes.

## Layer & Dependencies

- **Layer**: L1 Base (leaf library)
- **Downward library dependencies**: none
- **External / core dependencies**: `@prismshadow/penguin-core`, `undici`

## Exports

| Subpath | Contents |
| --- | --- |
| `.` | Barrel re-exporting all four modules below |
| `./no-proxy` | `LOOPBACK_NO_PROXY`, `LOCAL_NETWORKS`, `mergedNoProxy`, `agentNoProxy`, `isLocalDestination` |
| `./proxy` | `Proxy` (`@Interface()`), `ProxySettings`, `LocalFirstDispatcher`, `normalizeProxyUrl`, `envProxyAgentOptions`, `buildProxyDispatcher`, `installGlobalProxyDispatcher`, `applyProxySettings` |
| `./fetch-error` | `fetchFailureText` |
| `./proxy-probe` | `PROXY_PROBE_TARGETS`, `PROXY_PROBE_TIMEOUT_MS`, `ProxyProbeProvider`, `ProxyProbeOutcome`, `ProxyProbeTarget`, `ProxyProbeResult`, `ProxyProbeAttempt`, `ProxyProbeOptions`, `classifyProxyProbe`, `proxyProbeTarget`, `probeProxyReachability`, `probeProxyReachabilityOf` |

## Runtime Contract

1. **Dispatcher-only hook**: `installGlobalProxyDispatcher()` swaps Node 24's process-global undici dispatcher (`setGlobalDispatcher`) without replacing `globalThis.fetch`, preserving Node's built-in `Request` / `Response` / `Headers` classes. `applyProxySettings()` updates the dispatcher live without a restart.
2. **Local-first bypass**: `LocalFirstDispatcher` sends literal loopback, RFC1918 private, link-local, and ULA CIDR ranges (`LOCAL_NETWORKS`), plus `localhost` / `*.localhost` / `*.local`, directly without touching the configured proxy. `mergedNoProxy()` always preserves `localhost,127.0.0.1,::1`; `agentNoProxy()` adds the CIDR ranges and `.local` for launched agent subprocesses.
3. **Strict URL normalization**: `normalizeProxyUrl()` trims input, parses explicit `scheme://…` URLs with WHATWG `URL.parse`, and verifies acceptance with `new ProxyAgent({ uri })` so schemeless or unsupported inputs (`proxy:8080`, `socks4://`, `ftp://`, etc.) are rejected before persistence.
4. **Credential-free reachability probe**: `probeProxyReachability()` and `probeProxyReachabilityOf()` enforce the fixed `PROXY_PROBE_TARGETS` allowlist (rejecting non-allowlisted URLs without making a request), issue a single unauthenticated `GET` with `redirect: "manual"`, treat any HTTP status (including 3xx/401/403) as `reachable`, and classify transport failures as `timeout`, `dns`, `refused`, `tls`, or `network`.

## Non-Goals (Owned Elsewhere)

- **HMR runtime binding**: `RuntimeProxy` and `HMR_PROXY_RESOURCE_ID` (`platform.proxyControl`) live in `@prismshadow/penguin-server` (`packages/server/src/hmr/capabilities.ts`) so hot-reloaded platform generations call the host's single `applyProxySettings()`.
- **Settings persistence & admin HTTP routes**: `Settings` (`proxyForApp`, `proxyForAgent`, `proxyUrl`) and `/api/admin/settings` live in `@prismshadow/penguin-library-setting` and `AdminRoutes` in `@prismshadow/penguin-server`.
- **Agent subprocess environment injection**: `SessionEnv.proxyEnv()` in `@prismshadow/penguin-library-platform` consumes `agentNoProxy()` when injecting `HTTP_PROXY` / `HTTPS_PROXY` / `NO_PROXY` into spawned agent commands.
