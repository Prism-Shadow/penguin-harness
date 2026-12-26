/**
 * Unified plugin network fetch layer shared by both npm-backed release-asset installs
 * (`install.ts`) and installs made without npm (`direct-install.ts`):
 * - Enforces https everywhere (or plain http on loopback only) across the initial address and
 *   every manual redirect hop, forbidding https -> http downgrades.
 * - Sends the Harness `User-Agent` and flows through the global `fetch` dispatcher unless a
 *   caller injects one, so the server's outbound proxy and CA settings apply consistently.
 * - Surfaces real underlying transport causes via `fetchFailureText` (DNS, connect timeouts,
 *   proxy failures) instead of undici's bare `TypeError: fetch failed`.
 * - Supports both absolute windows (for small registry documents) and movement-based stall
 *   watchdogs (which time only waits for network input and pause during disk writes).
 * - Only trusts `Content-Length` when HTTP `Content-Encoding` is absent or `identity`, and
 *   only caps byte sizes when `maxBytes` is explicitly provided.
 */
import { userAgent } from "@prismshadow/penguin-core/version";
import { fetchWithFallback } from "./mirror-fetch.js";
import { fetchFailureText } from "@prismshadow/penguin-library-net/fetch-error";
import { InstallCancelled, installSignal, isInstallCancelled } from "./install-cancel.js";

/** Long enough for a registry document over a slow link; short enough that a dead address is not a hang. */
export const DOCUMENT_TIMEOUT_MS = 30_000;
/** Far past any plugin's document; the abbreviated form is kilobytes. */
export const DOCUMENT_MAX_BYTES = 32 * 1024 * 1024;
/**
 * How long a package's download may go without a byte before it counts as stalled: the
 * address is cut and the next one tried. A download that keeps moving has no ceiling at all
 * — a slow link is slow, not dead — so the big assets this server fetches itself are bounded
 * by movement, not by a clock (see FetchLimits.stallMs).
 */
export const TARBALL_STALL_MS = 30_000;
/** Report the first chunk, then one update per interval and the final byte count. */
export const TARBALL_PROGRESS_BYTES = 256 * 1024;
/** One address's answer that is not bytes: its HTTP status when it answered, and why. */
export class AddressError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
  ) {
    super(message);
  }
}

export interface FetchLimits {
  /** A later address can take over if this one cannot connect. */
  hasFallback?: boolean;
  fetch: typeof fetch;
  /**
   * The absolute window, whole answer included: set for the small registry documents, where
   * a dead address costs one window rather than a hang. A package's bytes are fetched with
   * `stallMs` instead — a slow download is legal, silence is not.
   */
  timeoutMs: number;
  /**
   * When set, the window is not a clock but movement: the answer is cut only after it has
   * gone this long without a byte (before the headers count too), and a download that keeps
   * moving may take as long as it takes. Leaves `timeoutMs` unused.
   */
  stallMs?: number;
  /** Optional absolute epoch timestamp (ms) shared across all mirror retries in `fetchFirst`. */
  deadlineMs?: number;
  /** Optional byte cap (required for in-memory `fetchWithin`; omitted for unbounded disk streaming). */
  maxBytes?: number;
  /** The Accept header sent. */
  mediaTypes?: string;
  /** Optional allowlist of permitted URL origins (`url.origin`) enforced on initial request and every redirect hop. */
  allowedOrigins?: ReadonlySet<string>;
  /** Called as the body arrives: bytes so far, and the total when the answer declared one. */
  onProgress?: (received: number, total: number | null) => void;
  /** Optional minimum byte delta between intermediate progress callbacks (first nonzero byte and EOF always fire). */
  progressIntervalBytes?: number;
  /** Called once headers have been validated (2xx, safe redirect, size check), before the first body chunk. */
  onHeaders?: (total: number | null) => void | Promise<void>;
}

const megabytes = (bytes: number) => `${Math.round(bytes / 1024 / 1024)} MB`;

/** As many hops as a release asset takes (GitHub's goes through one), and then some. */
const MAX_REDIRECTS = 10;

/** The hosts plain http is allowed to: this machine's own loopback. */
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/**
 * Whether an address may be fetched for a package's bytes: https anywhere, or http on this
 * machine's loopback (a registry or an index on the machine itself) — parsed, not prefix-
 * matched, and never with credentials in it. The sha512 the bytes are checked against is what
 * guards them; this keeps the fetch itself off plain http across a network. The same rule as
 * a published index's channel (registry.ts `indexChannelOf`).
 */
export function fetchableAddress(address: string): boolean {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return false;
  }
  if (url.username !== "" || url.password !== "") return false;
  if (url.protocol === "https:") return true;
  return url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname);
}

/**
 * Streams the body at `url` into `onChunk` with redirect policy, stall/timeout enforcement,
 * `Content-Encoding`-safe `Content-Length` checks, optional `maxBytes` cap, and guaranteed
 * body cancellation on error or abort.
 *
 * When `stallMs` is set, the watchdog is paused while awaiting `onHeaders` and `onChunk` so
 * slow disk writes never masquerade as network silence.
 */
export async function fetchStream(
  url: string,
  limits: FetchLimits,
  onChunk: (chunk: Uint8Array, total: number | null) => void | Promise<void>,
): Promise<{ received: number; total: number | null }> {
  const controller = new AbortController();
  const stallMs = limits.stallMs;
  let response: Response | null = null;
  let activeReader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let readerDone = false;
  // The body cancellation the watchdog started, awaited before this returns: once the watchdog
  // has cancelled the stream, the `finally` block's own cancel resolves at once, so without this
  // the caller would move on (to the next mirror, say) while the body is still being torn down.
  let cancelling: Promise<void> | null = null;
  let watchdog: ReturnType<typeof setTimeout> | undefined;

  const disarmWatchdog = () => {
    if (watchdog !== undefined) {
      clearTimeout(watchdog);
      watchdog = undefined;
    }
  };
  const armWatchdog = () => {
    disarmWatchdog();
    if (stallMs === undefined) {
      watchdog = setTimeout(() => {
        controller.abort();
        if (activeReader !== null) cancelling = activeReader.cancel().catch(() => undefined);
      }, limits.timeoutMs);
    } else {
      watchdog = setTimeout(() => {
        const cut = new AddressError(
          `went ${Math.round(stallMs / 1000)} s without a byte and was cut`,
        );
        controller.abort(cut);
        if (activeReader !== null) cancelling = activeReader.cancel(cut).catch(() => undefined);
      }, stallMs);
    }
  };

  if (stallMs === undefined) {
    // Absolute timeout covers the whole request lifecycle.
    armWatchdog();
  }

  // The install this download is for may be cancelled (install-cancel.ts): the request is
  // aborted, the body torn down, and the cancellation — not an address failure that would send
  // the caller to the next mirror — is what this throws.
  const outer = installSignal();
  const onOuterAbort = () => {
    const cut = new InstallCancelled();
    controller.abort(cut);
    if (activeReader !== null) cancelling = activeReader.cancel(cut).catch(() => undefined);
  };
  if (outer?.aborted === true) {
    disarmWatchdog();
    throw new InstallCancelled();
  }
  outer?.addEventListener("abort", onOuterAbort, { once: true });

  try {
    let at = url;
    const headers: Record<string, string> = {
      "User-Agent": userAgent(),
      ...(limits.mediaTypes !== undefined ? { accept: limits.mediaTypes } : {}),
    };
    for (let hop = 0; ; hop += 1) {
      if (!fetchableAddress(at)) {
        throw new AddressError(
          hop === 0
            ? "is not an https address"
            : `redirects to ${at}, which is not an https address`,
        );
      }
      const parsedAt = new URL(at);
      if (limits.allowedOrigins !== undefined && !limits.allowedOrigins.has(parsedAt.origin)) {
        throw new AddressError(
          hop === 0
            ? `origin ${parsedAt.origin} is not an authorized asset origin`
            : `redirects to unauthorized origin ${parsedAt.origin}`,
        );
      }
      try {
        if (stallMs !== undefined) armWatchdog();
        response = await fetchWithFallback(
          limits.fetch,
          at,
          {
            headers,
            redirect: "manual",
            signal: controller.signal,
          },
          limits.hasFallback === true,
        );
        if (stallMs !== undefined) disarmWatchdog();
      } catch (err) {
        if (stallMs !== undefined) disarmWatchdog();
        const cut = controller.signal.reason;
        if (cut instanceof AddressError || isInstallCancelled(cut)) throw cut;
        throw new AddressError(
          controller.signal.aborted
            ? `no answer within ${Math.round(limits.timeoutMs / 1000)} s`
            : `unreachable (${fetchFailureText(err)})`,
        );
      }
      const location = response.headers.get("location");
      if (response.status < 300 || response.status >= 400 || location === null) break;
      await response.body?.cancel().catch(() => undefined);
      response = null;
      if (hop >= MAX_REDIRECTS) {
        throw new AddressError(`redirects more than ${MAX_REDIRECTS} times`);
      }
      let parsedNext: URL;
      try {
        parsedNext = new URL(location, parsedAt);
      } catch {
        throw new AddressError(`redirects to malformed location ${JSON.stringify(location)}`);
      }
      if (parsedAt.protocol === "https:" && parsedNext.protocol !== "https:") {
        throw new AddressError(`redirects from https down to ${parsedNext.href}`);
      }
      at = parsedNext.href;
    }

    if (!response.ok) {
      throw new AddressError(`answered ${response.status}`, response.status);
    }

    // Only trust Content-Length as the decoded byte total when no HTTP Content-Encoding transforms it.
    const encoding = response.headers.get("content-encoding")?.trim().toLowerCase();
    const identityEncoding = encoding === undefined || encoding === "" || encoding === "identity";
    const lengthHeader = identityEncoding ? response.headers.get("content-length") : null;
    const parsedLength =
      lengthHeader !== null && /^\d+$/.test(lengthHeader) ? Number(lengthHeader) : null;
    const total =
      parsedLength !== null && Number.isSafeInteger(parsedLength) && parsedLength >= 0
        ? parsedLength
        : null;

    if (limits.maxBytes !== undefined && total !== null && total > limits.maxBytes) {
      throw new AddressError(`is ${megabytes(total)}, past the ${megabytes(limits.maxBytes)} cap`);
    }

    if (limits.onHeaders !== undefined) {
      await limits.onHeaders(total);
    }

    const interval = limits.progressIntervalBytes ?? 0;
    const progressTotal = total !== null && total > 0 ? total : null;
    if (limits.progressIntervalBytes !== undefined) {
      limits.onProgress?.(0, total);
    }

    let received = 0;
    let reported = 0;
    const reader = response.body?.getReader();
    activeReader = reader ?? null;
    try {
      while (reader !== undefined) {
        if (stallMs !== undefined) armWatchdog();
        const { done, value } = await reader.read();
        if (stallMs !== undefined) disarmWatchdog();
        if (controller.signal.aborted) {
          const cut = controller.signal.reason;
          if (cut instanceof AddressError || isInstallCancelled(cut)) throw cut;
          throw new AddressError(`did not finish within ${Math.round(limits.timeoutMs / 1000)} s`);
        }
        if (done) {
          readerDone = true;
          break;
        }
        if (limits.maxBytes !== undefined && received + value.byteLength > limits.maxBytes) {
          throw new AddressError(`runs past the ${megabytes(limits.maxBytes)} cap`);
        }
        received += value.byteLength;
        await onChunk(value, total);
        if (interval <= 0 || (reported === 0 && received > 0) || received - reported >= interval) {
          reported = received;
          limits.onProgress?.(received, interval > 0 ? total : progressTotal);
        }
      }
      if (reader === undefined) readerDone = true;
    } catch (err) {
      if (stallMs !== undefined) disarmWatchdog();
      if (err instanceof AddressError) throw err;
      const cut = controller.signal.reason;
      if (cut instanceof AddressError || isInstallCancelled(cut)) throw cut;
      if (controller.signal.aborted) {
        throw new AddressError(`did not finish within ${Math.round(limits.timeoutMs / 1000)} s`);
      }
      throw err;
    }

    if (total !== null && received !== total) {
      throw new AddressError(`ended after ${received} of the ${total} bytes its header named`);
    }
    if (interval > 0 && (received !== reported || reported === 0)) {
      limits.onProgress?.(received, total);
    }
    return { received, total };
  } finally {
    disarmWatchdog();
    outer?.removeEventListener("abort", onOuterAbort);
    if (!readerDone) {
      if (activeReader !== null) {
        await activeReader.cancel().catch(() => undefined);
      } else if (response?.body !== null && response?.body !== undefined) {
        await response.body.cancel().catch(() => undefined);
      }
    }
    // Cast: the watchdog's timer assigns it, which control-flow narrowing cannot see.
    await (cancelling as Promise<void> | null);
  }
}

/**
 * The body at `url`, whole in memory: refused (AddressError) on a non-2xx answer, a declared or
 * streamed length past `maxBytes`, or the window running out — before the headers or while the
 * body streams, the request is aborted either way.
 */
export async function fetchWithin(url: string, limits: FetchLimits): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let received = 0;
  try {
    const out = await fetchStream(url, limits, (chunk) => {
      chunks.push(chunk);
    });
    received = out.received;
  } catch (err) {
    if (err instanceof AddressError || isInstallCancelled(err)) throw err;
    throw new AddressError(`broke off (${fetchFailureText(err)})`);
  }
  const body = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

/** Why the walk stopped short of bytes: every address's failure, or the one answer that settles it. */
export class WalkError extends Error {
  constructor(
    message: string,
    /** The settling answer's status (a 404 document), when one stopped the walk. */
    readonly settled: number | null,
  ) {
    super(message);
  }
}

/**
 * The first address whose bytes `take` takes (it throws an AddressError to refuse them), in
 * order. A status in `settles` stops the walk with that status. Every address failed: a
 * WalkError naming each and why.
 */
export async function fetchFirst<T>(
  addresses: readonly string[],
  limits: FetchLimits,
  {
    take,
    settles = [],
  }: { take: (bytes: Uint8Array, address: string) => T; settles?: readonly number[] },
): Promise<T> {
  const failures: string[] = [];
  for (const address of addresses) {
    let attemptLimits = { ...limits, hasFallback: address !== addresses.at(-1) };
    if (limits.deadlineMs !== undefined) {
      const remaining = limits.deadlineMs - Date.now();
      if (remaining <= 0) {
        failures.push(`${address} timed out (plan deadline exceeded)`);
        break;
      }
      attemptLimits = { ...attemptLimits, timeoutMs: Math.min(limits.timeoutMs, remaining) };
    }
    try {
      return take(await fetchWithin(address, attemptLimits), address);
    } catch (err) {
      if (!(err instanceof AddressError)) throw err;
      if (err.status !== null && settles.includes(err.status)) {
        throw new WalkError(`${address} ${err.message}`, err.status);
      }
      failures.push(`${address} ${err.message}`);
    }
  }
  throw new WalkError(failures.join("; "), null);
}
