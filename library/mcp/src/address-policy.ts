/**
 * Which addresses a sign-in may contact. Its URLs come from documents that the MCP server, or the
 * authorization server it names, wrote: without a rule, either could make this host ask its own
 * network a question (SSRF). A server on the internet reaches the internet only; one that the
 * entry itself puts on this machine or on a private network may also name neighbours there.
 */
import { lookup as dnsLookup } from "node:dns/promises";
import net from "node:net";

/** From the widest audience to the narrowest. `forbidden` is never contacted, whatever the entry says. */
export type Zone = "public" | "private" | "loopback" | "forbidden";

/** Resolves a name to its addresses. */
export type Lookup = (hostname: string) => Promise<{ address: string; family: number }[]>;

export const systemLookup: Lookup = (hostname) => dnsLookup(hostname, { all: true });

function blockList(ranges: readonly string[]): net.BlockList {
  const list = new net.BlockList();
  for (const range of ranges) {
    const [address, prefix] = range.split("/") as [string, string];
    list.addSubnet(address, Number(prefix), net.isIPv6(address) ? "ipv6" : "ipv4");
  }
  return list;
}

const LOOPBACK = blockList(["127.0.0.0/8", "::1/128"]);
const PRIVATE = blockList([
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "100.64.0.0/10",
  "fc00::/7",
  "fec0::/10",
]);
/**
 * "This host", link-local (cloud metadata services among it), multicast and reserved ranges.
 * 198.18.0.0/15 is left out on purpose: desktop proxies answer every name with an address of
 * that range (fake-IP mode) and dial the real one themselves.
 */
const FORBIDDEN = blockList([
  "0.0.0.0/8",
  "169.254.0.0/16",
  "192.0.0.0/24",
  "224.0.0.0/4",
  "240.0.0.0/4",
  "::/128",
  "fe80::/10",
  "ff00::/8",
]);

/** The sixteen bytes of an IPv6 address, through the URL parser's one spelling of it. */
function ipv6Words(address: string): number[] {
  const compact = new URL(`http://[${address}]/`).hostname.slice(1, -1);
  const [head = "", tail] = compact.split("::") as [string, string | undefined];
  const words = (part: string) => (part === "" ? [] : part.split(":").map((w) => parseInt(w, 16)));
  const front = words(head);
  const back = tail === undefined ? [] : words(tail);
  return [...front, ...Array(8 - front.length - back.length).fill(0), ...back];
}

/** The IPv4 address an IPv6 one stands for (mapped, compatible, NAT64, 6to4), or null. */
function embeddedIpv4(address: string): string | null {
  const w = ipv6Words(address);
  const dotted = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  const zero = (from: number, to: number) => w.slice(from, to).every((x) => x === 0);
  if (zero(0, 5) && (w[5] === 0xffff || w[5] === 0) && !(w[6] === 0 && w[7]! <= 1)) {
    return dotted(w[6]!, w[7]!);
  }
  if (w[0] === 0x64 && w[1] === 0xff9b) return dotted(w[6]!, w[7]!);
  if (w[0] === 0x2002) return dotted(w[1]!, w[2]!);
  return null;
}

/** The zone of a literal IP address. */
export function zoneOfAddress(address: string): Zone {
  const plain = address.split("%")[0]!;
  const family = net.isIP(plain);
  if (family === 0) return "forbidden";
  if (family === 6) {
    const inner = embeddedIpv4(plain);
    if (inner !== null) return zoneOfAddress(inner);
  }
  const kind = family === 6 ? "ipv6" : "ipv4";
  if (FORBIDDEN.check(plain, kind)) return "forbidden";
  if (LOOPBACK.check(plain, kind)) return "loopback";
  if (PRIVATE.check(plain, kind)) return "private";
  return "public";
}

/** The zone a host shows by its spelling alone; null for a name that has to be resolved. */
export function zoneOfHost(hostname: string): Zone | null {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (net.isIP(host.split("%")[0]!) !== 0) return zoneOfAddress(host);
  const name = host.replace(/\.$/, "");
  return name === "localhost" || name.endsWith(".localhost") ? "loopback" : null;
}

/**
 * How far an entry's own server lets its sign-in reach. `itself`: a name that is answered from this
 * machine. Its own plain http stays here, but it opens nothing else: anybody can have a name
 * answered with 127.0.0.1.
 */
export type Reach = Exclude<Zone, "forbidden"> | "itself";

/** What one entry's sign-in may contact. */
export interface AddressPolicy {
  /** The entry's own origin: contacted wherever it is, because a person wrote it down. */
  ownOrigin: string;
  /** Where the entry's own server is, and with it what else may be contacted ({@link admits}). */
  reach: Reach;
  /** The entry spells a local address out, so plain http on such an address is its own choice. */
  literal: boolean;
  /** `reach` is settled: by the entry's spelling, or by where its server was connected to. */
  settled: boolean;
}

/**
 * The policy of an entry's address. A name is taken for a public one until connections to it say
 * otherwise ({@link learnReach}); `reach` is what an earlier sign-in learned. Never from a lookup
 * of its own: whoever answers for the name could answer that one differently.
 */
export function policyFor(entryUrl: string, reach?: Reach): AddressPolicy {
  const url = new URL(entryUrl);
  const written = zoneOfHost(url.hostname);
  if (written !== null) {
    const own = written === "forbidden" ? "public" : written;
    return { ownOrigin: url.origin, reach: own, literal: own !== "public", settled: true };
  }
  return {
    ownOrigin: url.origin,
    reach: reach ?? "public",
    literal: false,
    settled: reach !== undefined,
  };
}

/** Whether an address of this zone is on this machine or in the private network. */
export function isLocal(zone: Zone): boolean {
  return zone === "private" || zone === "loopback";
}

/**
 * Takes in where the entry's own server answered from. It is a local one only as long as every
 * answer came from a private address or from this machine; one public answer settles it for good.
 */
export function learnReach(policy: AddressPolicy, zones: readonly Zone[]): void {
  if (policy.literal || zones.length === 0) return;
  if (!zones.every(isLocal)) policy.reach = "public";
  else if (!policy.settled) policy.reach = zones.includes("loopback") ? "itself" : "private";
  policy.settled = true;
}

/**
 * Whether what is sent to the entry's own server could be read on its way: plain http, and not
 * known to stay on this machine or in the private network. Such a server gets no credential.
 */
export function isInClear(entryUrl: string, { reach }: Pick<AddressPolicy, "reach">): boolean {
  return new URL(entryUrl).protocol === "http:" && reach === "public";
}

/** Whether the policy admits an address of this zone. */
export function admits(policy: AddressPolicy, zone: Zone): boolean {
  if (zone === "forbidden") return false;
  if (zone === "public") return true;
  if (zone === "private") return policy.reach === "private" || policy.reach === "loopback";
  return policy.reach === "loopback";
}

/**
 * Whether a URL may be contacted, before anything is resolved: https, or plain http to a local
 * address when the entry itself is a spelled-out local one, or to the entry's own server once that
 * was seen to be local; no user info; and no literal address outside the policy. A name's
 * addresses are judged when the connection is made.
 */
export function admitsUrl(policy: AddressPolicy, target: URL): boolean {
  if (target.username !== "" || target.password !== "") return false;
  if (target.protocol !== "https:" && target.protocol !== "http:") return false;
  if (target.origin === policy.ownOrigin) return !isInClear(target.href, policy);
  const zone = zoneOfHost(target.hostname);
  if (target.protocol === "http:" && (!policy.literal || zone === null || zone === "public")) {
    return false;
  }
  return zone === null || admits(policy, zone);
}
