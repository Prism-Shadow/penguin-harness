/**
 * The fetch of a sign-in's own requests: discovery, registration, tokens, revocation. Their
 * addresses come from the MCP server or from the authorization server it names, so without a rule
 * either could have this host ask its own network a question (SSRF).
 *
 * The rule: https only, and no private address, except for the hosts that the entry itself names.
 * A name is looked up before the request. One that is answered differently right after leads to a
 * server that has no certificate for it. An entry at a literal local address may have its sign-in
 * described there too, over plain http; the page and the tokens need https beyond this machine.
 */
import { lookup as dnsLookup } from "node:dns/promises";
import net from "node:net";
import { userAgent } from "@prismshadow/penguin-core";

const TIMEOUT_MS = 10_000;
/** A refresh that was sent may have spent the refresh token, so it gets the time to answer. */
export const REFRESH_TIMEOUT_MS = 45_000;
const MAX_BODY_BYTES = 1024 * 1024;

/** A TypeError because the SDK takes one for "stop", and any other error for "try the next address". */
export class SignInFetchError extends TypeError {
  override readonly name = "SignInFetchError";
  constructor(
    readonly code: "unsafe_address" | "unreachable",
    message: string,
  ) {
    super(message);
  }
}

export type FetchFn = (url: string | URL, init?: RequestInit) => Promise<Response>;
/** Resolves a name to its addresses. */
export type Lookup = (hostname: string) => Promise<{ address: string }[]>;

type Zone = "public" | "private" | "loopback" | "forbidden";

const ZONES = Object.entries({
  loopback: ["127.0.0.0/8", "::1/128"],
  private: ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10", "fc00::/7"],
  // "This host", link-local (cloud metadata services among it), multicast, reserved. Not
  // 198.18.0.0/15: desktop proxies answer every name from there and dial the real address.
  forbidden: [
    ...["0.0.0.0/8", "169.254.0.0/16", "192.0.0.0/24", "224.0.0.0/4", "240.0.0.0/4"],
    ...["::/128", "fe80::/10", "fec0::/10", "ff00::/8"],
  ],
}).map(([zone, ranges]) => {
  const list = new net.BlockList();
  for (const range of ranges) {
    const [address, prefix] = range.split("/") as [string, string];
    list.addSubnet(address, Number(prefix), net.isIPv6(address) ? "ipv6" : "ipv4");
  }
  return [zone as Zone, list] as const;
});

/** The zone of an IP address; an IPv4 one written as IPv6 counts as what it is. */
function zoneOfAddress(address: string): Zone {
  const plain = address.split("%")[0]!;
  const family = net.isIPv6(plain) ? "ipv6" : "ipv4";
  return ZONES.find(([, list]) => list.check(plain, family))?.[0] ?? "public";
}

/** The zone that a URL's host shows by its spelling; null for a name that has to be looked up. */
function zoneOfHost({ hostname }: URL): Zone | null {
  const host = hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) !== 0) return zoneOfAddress(host);
  return /(?:^|\.)localhost\.?$/.test(host) ? "loopback" : null;
}

const isLocal = (zone: Zone | null): boolean => zone === "loopback" || zone === "private";

/** Whether a token can be sent to this address without being read on its way. */
export function mayCarryToken(serverUrl: string): boolean {
  const url = new URL(serverUrl);
  return url.protocol === "https:" || isLocal(zoneOfHost(url));
}

/** Whether a person, or a code, may be sent there: https, or on this machine when the server is there too. */
export function mayOpen(page: URL, serverUrl: string): boolean {
  if (page.protocol === "https:") return true;
  const zones = [zoneOfHost(page), zoneOfHost(new URL(serverUrl))];
  return page.protocol === "http:" && zones.every((zone) => zone === "loopback");
}

/** Takes the body up to the size a sign-in document may have. */
async function readBody(response: Response): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += (chunk as Uint8Array).byteLength;
    if (size > MAX_BODY_BYTES) throw new Error("too large");
    chunks.push(chunk as Uint8Array);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

/** The fetch for the sign-in of one entry: its address, and the issuer it names. */
export function signInFetch(
  entry: { url: string; issuer?: string },
  {
    timeoutMs = TIMEOUT_MS,
    lookup = (name) => dnsLookup(name, { all: true }),
  }: { timeoutMs?: number; lookup?: Lookup } = {},
): FetchFn {
  const server = new URL(entry.url);
  const home = zoneOfHost(server);
  const named = [server, ...(entry.issuer !== undefined ? [new URL(entry.issuer)] : [])];

  const admits = async (url: URL): Promise<boolean> => {
    const zone = zoneOfHost(url);
    if (isLocal(home) && isLocal(zone) && (home === "loopback" || home === zone)) return true;
    if (url.protocol !== "https:") return false;
    if (named.some(({ hostname }) => hostname === url.hostname)) return true;
    if (zone !== null) return zone === "public";
    // A name that only an outbound proxy can resolve is not found here; the proxy judges it.
    const found = await lookup(url.hostname).catch(() => []);
    return found.every(({ address }) => zoneOfAddress(address) === "public");
  };

  return async (input, init) => {
    const url = new URL(input);
    if (!(await admits(url))) {
      throw new SignInFetchError("unsafe_address", "The sign-in leads to a private address.");
    }
    const headers = new Headers(init?.headers);
    headers.set("user-agent", userAgent());
    try {
      const response = await fetch(url, {
        ...init,
        headers,
        // The SDK follows the redirects that stay on one origin, and each comes back here.
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
      });
      const body = [204, 205, 304].includes(response.status) ? null : await readBody(response);
      return new Response(body, response);
    } catch {
      // Without the cause: it may quote the request, which can hold a code or a refresh token.
      throw new SignInFetchError("unreachable", "The sign-in service did not answer.");
    }
  };
}
