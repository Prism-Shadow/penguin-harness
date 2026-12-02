import type { LookupAddress } from "node:dns";
import { lookup as dnsLookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

export type SsrfErrorCode =
  | "invalid_url"
  | "https_required"
  | "host_not_allowed"
  | "blocked_ip"
  | "dns_resolution_failed"
  | "redirect_disallowed";

export class SsrfError extends Error {
  readonly name = "SsrfError";

  constructor(
    readonly code: SsrfErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export interface SsrfPolicy {
  /** Require HTTPS for non-loopback endpoints. Defaults to true. */
  requireHttpsForRemote?: boolean;
  /** Allow loopback targets (`127.0.0.0/8`, `::1`, `localhost`). Defaults to true. */
  allowLoopback?: boolean;
  /** Explicit private/enterprise CIDRs permitted (cannot override cloud metadata or link-local). */
  allowedCidrs?: readonly string[];
  /** Optional hostname allowlist (exact names or `*.example.com` wildcard suffixes). */
  allowedHosts?: readonly string[];
}

export type HostLookupFn = (hostname: string) => Promise<readonly LookupAddress[]>;

export interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}

const PERMANENT_BLOCK_LIST = buildPermanentBlockList();
const LOOPBACK_BLOCK_LIST = buildLoopbackBlockList();
const PRIVATE_BLOCK_LIST = buildPrivateBlockList();

function buildPermanentBlockList(): BlockList {
  const list = new BlockList();
  list.addSubnet("0.0.0.0", 8, "ipv4");
  list.addSubnet("169.254.0.0", 16, "ipv4");
  list.addSubnet("224.0.0.0", 4, "ipv4");
  list.addSubnet("240.0.0.0", 4, "ipv4");
  list.addAddress("255.255.255.255", "ipv4");
  list.addAddress("::", "ipv6");
  list.addSubnet("fe80::", 10, "ipv6");
  list.addSubnet("ff00::", 8, "ipv6");
  list.addSubnet("64:ff9b::", 96, "ipv6");
  return list;
}

function buildLoopbackBlockList(): BlockList {
  const list = new BlockList();
  list.addSubnet("127.0.0.0", 8, "ipv4");
  list.addAddress("::1", "ipv6");
  return list;
}

function buildPrivateBlockList(): BlockList {
  const list = new BlockList();
  list.addSubnet("10.0.0.0", 8, "ipv4");
  list.addSubnet("100.64.0.0", 10, "ipv4");
  list.addSubnet("172.16.0.0", 12, "ipv4");
  list.addSubnet("192.0.0.0", 24, "ipv4");
  list.addSubnet("192.0.2.0", 24, "ipv4");
  list.addSubnet("192.168.0.0", 16, "ipv4");
  list.addSubnet("198.18.0.0", 15, "ipv4");
  list.addSubnet("198.51.100.0", 24, "ipv4");
  list.addSubnet("203.0.113.0", 24, "ipv4");
  list.addSubnet("fc00::", 7, "ipv6");
  list.addSubnet("2001:db8::", 32, "ipv6");
  return list;
}

export function stripIpBrackets(host: string): string {
  return host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
}

export function parseCidrList(cidrs: readonly string[]): BlockList {
  const list = new BlockList();
  for (const raw of cidrs) {
    const entry = raw.trim();
    if (entry === "") continue;
    const slash = entry.indexOf("/");
    if (slash === -1) {
      const addr = stripIpBrackets(entry);
      const family = isIP(addr);
      if (family === 0) throw new Error(`Invalid CIDR/IP entry: ${JSON.stringify(entry)}.`);
      list.addAddress(addr, family === 4 ? "ipv4" : "ipv6");
      continue;
    }
    const addr = stripIpBrackets(entry.slice(0, slash));
    const prefixText = entry.slice(slash + 1);
    const prefix = Number(prefixText);
    const family = isIP(addr);
    const maxPrefix = family === 4 ? 32 : family === 6 ? 128 : 0;
    if (family === 0 || !/^\d+$/.test(prefixText) || prefix < 0 || prefix > maxPrefix) {
      throw new Error(`Invalid CIDR entry: ${JSON.stringify(entry)}.`);
    }
    list.addSubnet(addr, prefix, family === 4 ? "ipv4" : "ipv6");
  }
  return list;
}

export function normalizeIpAddress(raw: string): { ip: string; family: 4 | 6 } | null {
  const clean = stripIpBrackets(raw.trim());
  if (clean === "" || clean.includes("%")) return null;
  const kind = isIP(clean);
  if (kind === 4) return { ip: clean, family: 4 };
  if (kind !== 6) return null;

  const bytes = parseIpv6Bytes(clean);
  if (bytes === null) return null;
  if (bytes.subarray(0, 10).every((b) => b === 0) && bytes[10] === 0xff && bytes[11] === 0xff) {
    return { ip: `${bytes[12]}.${bytes[13]}.${bytes[14]}.${bytes[15]}`, family: 4 };
  }
  return { ip: clean.toLowerCase(), family: 6 };
}

function parseIpv6Bytes(address: string): Uint8Array | null {
  const doubleColon = address.indexOf("::");
  if (doubleColon !== -1 && address.indexOf("::", doubleColon + 2) !== -1) return null;

  const [leftRaw, rightRaw] =
    doubleColon === -1
      ? [address, ""]
      : [address.slice(0, doubleColon), address.slice(doubleColon + 2)];
  const left = expandIpv6Side(leftRaw);
  const right = doubleColon === -1 ? [] : expandIpv6Side(rightRaw);
  if (left === null || right === null) return null;

  const missing = 8 - (left.length + right.length);
  if (doubleColon === -1 ? missing !== 0 : missing < 1) return null;

  const groups = [...left, ...new Array<number>(missing).fill(0), ...right];
  if (groups.length !== 8) return null;
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 8; i++) {
    const g = groups[i]!;
    bytes[i * 2] = (g >> 8) & 0xff;
    bytes[i * 2 + 1] = g & 0xff;
  }
  return bytes;
}

function expandIpv6Side(side: string): number[] | null {
  if (side === "") return [];
  const parts = side.split(":");
  const groups: number[] = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    if (part.includes(".")) {
      if (i !== parts.length - 1 || isIP(part) !== 4) return null;
      const octets = part.split(".").map(Number);
      groups.push((octets[0]! << 8) | octets[1]!, (octets[2]! << 8) | octets[3]!);
      continue;
    }
    if (!/^[0-9a-fA-F]{1,4}$/.test(part)) return null;
    groups.push(Number.parseInt(part, 16));
  }
  return groups;
}

export function isLoopbackHostname(hostname: string): boolean {
  const clean = stripIpBrackets(hostname).toLowerCase();
  if (clean === "localhost" || clean.endsWith(".localhost")) return true;
  const norm = normalizeIpAddress(clean);
  if (norm === null) return false;
  return LOOPBACK_BLOCK_LIST.check(norm.ip, norm.family === 4 ? "ipv4" : "ipv6");
}

function matchesHostAllowlist(hostname: string, allowlist: readonly string[]): boolean {
  const target = stripIpBrackets(hostname).toLowerCase();
  for (const rawPattern of allowlist) {
    const pattern = rawPattern.trim().toLowerCase();
    if (pattern === "") continue;
    if (pattern.startsWith("*.")) {
      const suffix = pattern.slice(1); // `.corp.internal`
      if (target.length > suffix.length && target.endsWith(suffix)) return true;
    } else if (target === stripIpBrackets(pattern)) {
      return true;
    }
  }
  return false;
}

export function assertAllowedIp(rawIp: string, policy: SsrfPolicy = {}): ResolvedAddress {
  const norm = normalizeIpAddress(rawIp);
  if (norm === null) {
    throw new SsrfError(
      "blocked_ip",
      `Invalid or unsupported IP address ${JSON.stringify(rawIp)}.`,
    );
  }
  const type = norm.family === 4 ? "ipv4" : "ipv6";
  if (PERMANENT_BLOCK_LIST.check(norm.ip, type)) {
    throw new SsrfError("blocked_ip", `Target IP ${norm.ip} is in a permanently blocked range.`);
  }
  const allowlist =
    policy.allowedCidrs !== undefined && policy.allowedCidrs.length > 0
      ? parseCidrList(policy.allowedCidrs)
      : null;
  if (allowlist !== null && allowlist.check(norm.ip, type)) {
    return { address: norm.ip, family: norm.family };
  }
  if (LOOPBACK_BLOCK_LIST.check(norm.ip, type)) {
    if (policy.allowLoopback === false) {
      throw new SsrfError("blocked_ip", `Loopback target IP ${norm.ip} is disallowed by policy.`);
    }
    return { address: norm.ip, family: norm.family };
  }
  if (PRIVATE_BLOCK_LIST.check(norm.ip, type)) {
    throw new SsrfError(
      "blocked_ip",
      `Private or reserved IP ${norm.ip} is blocked by SSRF policy.`,
    );
  }
  return { address: norm.ip, family: norm.family };
}

export function validateAdapterUrl(rawUrl: string, policy: SsrfPolicy = {}): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new SsrfError("invalid_url", "endpoint_url must be a valid absolute URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new SsrfError("invalid_url", "endpoint_url must use http:// or https://.");
  }
  if (parsed.username !== "" || parsed.password !== "") {
    throw new SsrfError("invalid_url", "endpoint_url must not contain embedded credentials.");
  }
  if (parsed.hostname === "") {
    throw new SsrfError("invalid_url", "endpoint_url must include a hostname.");
  }
  if (
    policy.allowedHosts !== undefined &&
    policy.allowedHosts.length > 0 &&
    !matchesHostAllowlist(parsed.hostname, policy.allowedHosts)
  ) {
    throw new SsrfError(
      "host_not_allowed",
      `Target host ${parsed.hostname} is not in allowed adapter hosts.`,
    );
  }
  const loopbackHost = isLoopbackHostname(parsed.hostname);
  if (!loopbackHost && parsed.protocol !== "https:" && policy.requireHttpsForRemote !== false) {
    throw new SsrfError("https_required", "Remote adapter endpoints must use https://.");
  }
  if (
    loopbackHost &&
    policy.allowLoopback === false &&
    !matchesAllowedCidrLiteral(parsed.hostname, policy)
  ) {
    throw new SsrfError("blocked_ip", "Loopback adapter endpoints are disallowed by policy.");
  }
  const cleanHost = stripIpBrackets(parsed.hostname);
  if (cleanHost.includes("%") || isIP(cleanHost) !== 0) {
    assertAllowedIp(cleanHost, policy);
  }
  return parsed;
}

function matchesAllowedCidrLiteral(hostname: string, policy: SsrfPolicy): boolean {
  const norm = normalizeIpAddress(hostname);
  if (norm === null || policy.allowedCidrs === undefined || policy.allowedCidrs.length === 0) {
    return false;
  }
  const list = parseCidrList(policy.allowedCidrs);
  return list.check(norm.ip, norm.family === 4 ? "ipv4" : "ipv6");
}

const defaultLookup: HostLookupFn = (hostname) =>
  dnsLookup(hostname, { all: true, verbatim: true });

export async function resolveAndValidateHost(
  url: URL,
  policy: SsrfPolicy = {},
  lookup: HostLookupFn = defaultLookup,
): Promise<ResolvedAddress> {
  const cleanHost = stripIpBrackets(url.hostname);
  if (cleanHost.includes("%") || isIP(cleanHost) !== 0) {
    return assertAllowedIp(cleanHost, policy);
  }
  let entries: readonly LookupAddress[];
  try {
    entries = await lookup(cleanHost);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new SsrfError("dns_resolution_failed", `Failed to resolve ${cleanHost}: ${message}`);
  }
  if (entries.length === 0) {
    throw new SsrfError("dns_resolution_failed", `No DNS records found for ${cleanHost}.`);
  }
  const resolved: ResolvedAddress[] = [];
  for (const entry of entries) {
    resolved.push(assertAllowedIp(entry.address, policy));
  }
  return resolved[0]!;
}
