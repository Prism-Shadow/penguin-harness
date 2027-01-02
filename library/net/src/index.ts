/**
 * L1 outbound networking (`@prismshadow/penguin-library-net`).
 *
 * Owns process-wide outbound proxy control (`Proxy`, `ProxySettings`, `applyProxySettings`,
 * `installGlobalProxyDispatcher`, `normalizeProxyUrl`), local-network bypass
 * (`LocalFirstDispatcher`, `LOCAL_NETWORKS`, `LOOPBACK_NO_PROXY`, `mergedNoProxy`,
 * `agentNoProxy`, `isLocalDestination`), structured fetch error formatting
 * (`fetchFailureText`), and unauthenticated provider reachability probes
 * (`PROXY_PROBE_TARGETS`, `classifyProxyProbe`, `proxyProbeTarget`,
 * `probeProxyReachabilityOf`).
 */
export * from "./no-proxy.js";
export * from "./proxy.js";
export * from "./fetch-error.js";
export * from "./proxy-probe.js";
