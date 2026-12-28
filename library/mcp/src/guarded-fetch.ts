/**
 * The fetch every request of a sign-in goes through: discovery, registration, the token endpoint,
 * the revocation. It contacts only what the entry's {@link AddressPolicy} admits, judged on the
 * address the connection is really made to; it follows no redirect by itself (the SDK follows
 * those that stay on the same origin, and each of its steps comes back here); and it ends after a
 * time and a size.
 *
 * Through an outbound proxy the proxy resolves the names, so only spelled-out addresses can be
 * judged there.
 */
import { Agent, type Dispatcher } from "undici";
import { userAgent } from "@prismshadow/penguin-core";
import {
  admits,
  admitsUrl,
  isLocal,
  learnReach,
  policyFor,
  systemLookup,
  zoneOfAddress,
  zoneOfHost,
  type AddressPolicy,
  type Lookup,
  type Reach,
  type Zone,
} from "./address-policy.js";

export const REQUEST_TIMEOUT_MS = 10_000;
/** A refresh that was sent may have spent the refresh token, so it gets the time to answer. */
export const REFRESH_TIMEOUT_MS = 45_000;
const MAX_BODY_BYTES = 1024 * 1024;

/**
 * Both failures are TypeErrors because the SDK reads one as "the network failed, stop" and any
 * other error of a metadata request as "there is none here, guess the next address".
 */
export class UnsafeAddressError extends TypeError {
  override readonly name = "UnsafeAddressError";
  constructor() {
    super("The address is not one this server may contact for this MCP server.");
  }
}
export class UnreachableError extends TypeError {
  override readonly name = "UnreachableError";
  constructor(reason: string) {
    super(`The server did not answer (${reason}).`);
  }
}

/** The connect-time name resolution a dispatcher is built around (`net.connect`'s `lookup`). */
export type ConnectLookup = (
  hostname: string,
  options: { all?: boolean | undefined },
  callback: (
    err: Error | null,
    address: string | { address: string; family: number }[],
    family?: number,
  ) => void,
) => void;

/** Opens the connections of one request; the host hands in one that goes by its proxy settings. */
export type OpenDispatcher = (lookup: ConnectLookup) => Dispatcher;

const direct: OpenDispatcher = (lookup) => new Agent({ connect: { lookup: lookup as never } });

export interface GuardedFetchOptions {
  openDispatcher?: OpenDispatcher;
  lookup?: Lookup;
}

export type FetchFn = (url: string | URL, init?: RequestInit) => Promise<Response>;

function causedBy(err: unknown): UnsafeAddressError | null {
  for (let e = err; e instanceof Error; e = e.cause) {
    if (e instanceof UnsafeAddressError) return e;
  }
  return null;
}

/** The body up to the size a sign-in document may have. */
async function readBody(response: Response): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += (chunk as Uint8Array).byteLength;
    if (size > MAX_BODY_BYTES) throw new UnreachableError("the answer is too large");
    chunks.push(chunk as Uint8Array);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}

/** Makes the fetches of single entries. */
export class GuardedFetch {
  private readonly openDispatcher: OpenDispatcher;
  private readonly lookup: Lookup;

  constructor(options: GuardedFetchOptions = {}) {
    this.openDispatcher = options.openDispatcher ?? direct;
    this.lookup = options.lookup ?? systemLookup;
  }

  /** The policy of one entry; its fetches settle how far it reaches, so one sign-in keeps to one. */
  policy(entryUrl: string, reach?: Reach): AddressPolicy {
    return policyFor(entryUrl, reach);
  }

  /**
   * Whether what is sent to the entry's server now stays on this machine or in the private network,
   * or is encrypted: asked for the requests that others make. A plain http name has to resolve to a
   * local address and to none on the internet; a link-local one beside it, as `.local` names have,
   * leads nowhere else either. It may still be answered differently when the connection is made.
   */
  async isSafeToSend(entryUrl: string): Promise<boolean> {
    const { protocol, hostname } = new URL(entryUrl);
    if (protocol !== "http:") return true;
    const written = zoneOfHost(hostname);
    if (written !== null) return isLocal(written);
    const found = await this.lookup(hostname).catch(() => []);
    const zones = found.map(({ address }) => zoneOfAddress(address));
    return zones.some(isLocal) && !zones.includes("public");
  }

  /**
   * A fetch for one entry's sign-in. `probe` is for asking the entry's own server whether it wants
   * one: nothing secret is sent, so it goes to plain http wherever that is, and the body, which
   * may be a stream that never ends, is dropped.
   */
  for(policy: AddressPolicy, options: { timeoutMs?: number; probe?: boolean } = {}): FetchFn {
    return async (input, init) => {
      const url = new URL(input);
      const own = url.origin === policy.ownOrigin;
      const probe = own && options.probe === true;
      if (!probe && !admitsUrl(policy, url)) throw new UnsafeAddressError();
      const isPlain = url.protocol === "http:" && !probe;
      let zones: Zone[] = [];
      const dispatcher = this.openDispatcher((hostname, asked, callback) => {
        this.lookup(hostname).then(
          (found) => {
            // A `.local` name often has a link-local address beside its real one. That says nothing
            // about where the server is, and isn't needed to reach it.
            const hasLocal = found.some(({ address }) => isLocal(zoneOfAddress(address)));
            const usable = found.filter(({ address }) => {
              const zone = zoneOfAddress(address);
              if (isPlain && !isLocal(zone)) return false;
              if (hasLocal && zone === "forbidden") return false;
              return own || admits(policy, zone);
            });
            if (own && hostname === url.hostname) {
              zones = usable.map(({ address }) => zoneOfAddress(address));
            }
            if (usable.length === 0) callback(new UnsafeAddressError(), "");
            else if (asked.all === true) callback(null, usable);
            else callback(null, usable[0]!.address, usable[0]!.family);
          },
          (err: Error) => callback(err, ""),
        );
      });
      const headers = new Headers(init?.headers);
      if (!headers.has("user-agent")) headers.set("user-agent", userAgent());
      const timeout = AbortSignal.timeout(options.timeoutMs ?? REQUEST_TIMEOUT_MS);
      try {
        const response = await fetch(url, {
          ...init,
          headers,
          redirect: "manual",
          signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
          // Two type packages of one library: the runtime's fetch takes npm undici's dispatchers.
          dispatcher: dispatcher as never,
        });
        learnReach(policy, zones);
        const bodiless = options.probe === true || [204, 205, 304].includes(response.status);
        const body = bodiless ? null : await readBody(response);
        return new Response(body, { status: response.status, headers: response.headers });
      } catch (err) {
        if (err instanceof UnreachableError) throw err;
        // The cause may quote the request, which can hold a code or a refresh token.
        throw (
          causedBy(err) ?? new UnreachableError(timeout.aborted ? "timed out" : "no connection")
        );
      } finally {
        void dispatcher.destroy().catch(() => {});
      }
    };
  }
}
