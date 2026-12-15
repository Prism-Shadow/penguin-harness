/**
 * Pure loopback/NO_PROXY and CLI-shim path helpers shared by the server host (`net/proxy`,
 * `services/cli-shim`) and the platform's SessionManager (`library/platform/src/agent-env.ts`):
 * one definition here so host networking and launched agent subprocesses never diverge and
 * host layers do not import `library/platform`.
 */
import path from "node:path";

/** Loopback names every effective NO_PROXY must contain. */
export const LOOPBACK_NO_PROXY = ["localhost", "127.0.0.1", "::1"] as const;

/**
 * Loopback, the private ranges and link-local, IPv4 and IPv6: the destinations no proxy is
 * used for. Spelled as CIDR ranges because that is also how they reach a command's NO_PROXY
 * (see `agentNoProxy`), which curl (7.86 and later), Python and Go read.
 */
export const LOCAL_NETWORKS = [
  "127.0.0.0/8",
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "169.254.0.0/16",
  "::1/128",
  "fc00::/7",
  "fe80::/10",
] as const;

/**
 * The effective NO_PROXY: the environment's entries (lowercase spelling first, matching
 * undici's own precedence) with the loopback names appended when missing. `env`
 * defaults to the real process environment.
 */
export function mergedNoProxy(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.no_proxy ?? env.NO_PROXY ?? "";
  // Same separators undici's parser accepts (comma or whitespace).
  const entries = raw.split(/[,\s]/).filter((e) => e !== "");
  const present = new Set(entries.map((e) => e.toLowerCase()));
  for (const name of LOOPBACK_NO_PROXY) {
    if (!present.has(name)) entries.push(name);
  }
  return entries.join(",");
}

/**
 * The NO_PROXY a command an Agent runs is given when the explicit proxy address is injected
 * (the Session environment's proxy policy): {@link mergedNoProxy}, then the local ranges of
 * {@link LOCAL_NETWORKS} as CIDR entries and `.local`, so a command bypasses the proxy for
 * the same destinations this server does. A tool that does not read CIDR entries skips them.
 */
export function agentNoProxy(env: NodeJS.ProcessEnv = process.env): string {
  const entries = mergedNoProxy(env).split(",");
  const present = new Set(entries.map((e) => e.toLowerCase()));
  for (const entry of [...LOCAL_NETWORKS.filter((range) => range !== "::1/128"), ".local"]) {
    if (!present.has(entry)) entries.push(entry);
  }
  return entries.join(",");
}

/** `<root>/bin`, the directory the shim is written to and the Session puts on PATH. */
export function cliShimDir(root: string): string {
  return path.join(root, "bin");
}
