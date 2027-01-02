/**
 * Pure NO_PROXY and local-network destination policy shared across the process's outbound
 * dispatcher (`proxy.ts`) and launched agent subprocesses (`SessionManager`).
 */
import net from "node:net";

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

const localNetworks = new net.BlockList();
for (const range of LOCAL_NETWORKS) {
  const [address, prefix] = range.split("/") as [string, string];
  localNetworks.addSubnet(address, Number(prefix), net.isIPv6(address) ? "ipv6" : "ipv4");
}

/**
 * The effective NO_PROXY: the environment's entries (lowercase spelling first, matching
 * undici's own precedence) with the loopback names appended when missing. `env`
 * defaults to the real process environment.
 */
export function mergedNoProxy(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.no_proxy ?? env.NO_PROXY ?? "";
  if (raw.trim() === "*") return "*";
  // Same separators undici's parser accepts (comma or whitespace). Drop any stray `*`
  // inside a mixed list: undici only treats a lone `*` as bypass-all, whereas Go
  // subprocesses treat `*` anywhere in the list as bypass-all.
  const entries = raw.split(/[,\s]/).filter((e) => e !== "" && e !== "*");
  const present = new Set(entries.map((e) => e.toLowerCase()));
  for (const name of LOOPBACK_NO_PROXY) {
    if (!present.has(name)) entries.push(name);
  }
  return entries.join(",");
}

/**
 * The NO_PROXY a command an Agent runs is given when the explicit proxy address is injected
 * (the Session environment's proxy policy): `mergedNoProxy`, then the local ranges of
 * `LOCAL_NETWORKS` as CIDR entries and `.local`, so a command bypasses the proxy for
 * the same destinations this server does. A tool that does not read CIDR entries skips them.
 */
export function agentNoProxy(env: NodeJS.ProcessEnv = process.env): string {
  const merged = mergedNoProxy(env);
  if (merged === "*") return "*";
  const entries = merged.split(",");
  const present = new Set(entries.map((e) => e.toLowerCase()));
  for (const entry of [...LOCAL_NETWORKS.filter((range) => range !== "::1/128"), ".local"]) {
    if (!present.has(entry)) entries.push(entry);
  }
  return entries.join(",");
}

/**
 * Whether a destination host — a URL's hostname, IPv6 brackets and all — is local: a literal
 * address in `LOCAL_NETWORKS` (an IPv4-mapped IPv6 one included), or a `localhost` or
 * `.local` name. Names are not resolved.
 */
export function isLocalDestination(host: string): boolean {
  let name = host.trim().toLowerCase();
  if (name.startsWith("[") && name.endsWith("]")) name = name.slice(1, -1);
  if (name.endsWith(".")) name = name.slice(0, -1);
  if (name === "localhost" || name.endsWith(".localhost") || name.endsWith(".local")) return true;
  // A zone id (`fe80::1%en0`) names the interface, not the address.
  const address = name.split("%")[0]!;
  const family = net.isIP(address);
  if (family === 0) return false;
  return localNetworks.check(address, family === 6 ? "ipv6" : "ipv4");
}
