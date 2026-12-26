/**
 * Reachability and latency probe for the well-known model provider hosts, behind the proxy
 * settings page's test button.
 *
 * The question is "can THIS SERVER reach the provider, and how long does one round trip
 * take" — the outbound path the admin proxy settings configure. It travels the configured
 * path for free: the runtime's `fetch` resolves the process-global dispatcher per call, and
 * that dispatcher is what the proxy settings drive (see `proxy.ts`).
 *
 * Reachable is judged by the fact that an answer arrived AT ALL, and any HTTP status counts
 * — 401 and 403 included. Unreachable means the transport failed, and the failure keeps a
 * short kind (`timeout`, `dns`, `refused`, `tls`, `network`) so an admin can tell a
 * black-holed proxy from a name with no route behind it.
 *
 * No provider credential is ever sent — neither the caller's nor the process environment's
 * (a configured proxy may still receive its own proxy credentials). The target list is
 * hard-coded and the endpoint takes no URL from anyone — only a provider id, matched
 * against that list, to prevent SSRF.
 */
import { userAgent } from "@prismshadow/penguin-core/version";

/**
 * The endpoints the proxy reachability probe covers. A fixed list: the route takes a provider
 * id from this set and never a URL, so nothing a caller sends decides what the server fetches.
 *
 * GLM is two entries rather than one because it is two hosts: Z.AI serves the global endpoint
 * and BigModel the mainland one, they are reached over different routes, and a proxy can carry
 * one and not the other.
 */
export type ProxyProbeProvider =
  "openai" | "anthropic" | "gemini" | "deepseek" | "zai" | "bigmodel";

/**
 * One probe's verdict. `reachable` means an HTTP answer arrived, whatever its status — a
 * rejected credential still proves the whole path works. The rest are transport failures:
 * `timeout` (no answer within the probe's window), `dns` (the name never became an address),
 * `refused` (the connection was refused at the TCP level), `tls` (the handshake or the
 * certificate failed) and `network` (anything else).
 */
export type ProxyProbeOutcome = "reachable" | "timeout" | "dns" | "refused" | "tls" | "network";

/** One probe target served before any probe runs. */
export interface ProxyProbeTarget {
  provider: ProxyProbeProvider;
  /** The exact URL a probe requests, unauthenticated. */
  url: string;
}

/** One provider's probe result. */
export interface ProxyProbeResult extends ProxyProbeTarget {
  outcome: ProxyProbeOutcome;
  /** Wall time in milliseconds until the answer's headers arrived, or until the attempt failed. */
  ms: number;
  /** The HTTP status, present only when `outcome` is `reachable`. */
  status?: number;
}

/**
 * The fixed probe targets, using the cheapest unauthenticated GET endpoint that proves the
 * real outbound path for each provider host.
 */
export const PROXY_PROBE_TARGETS: readonly ProxyProbeTarget[] = Object.freeze([
  Object.freeze({ provider: "openai", url: "https://api.openai.com/v1/models" }),
  Object.freeze({ provider: "anthropic", url: "https://api.anthropic.com/v1/models" }),
  Object.freeze({
    provider: "gemini",
    url: "https://generativelanguage.googleapis.com/v1beta/models",
  }),
  Object.freeze({ provider: "deepseek", url: "https://api.deepseek.com/models" }),
  Object.freeze({ provider: "zai", url: "https://api.z.ai/api/paas/v4/models" }),
  Object.freeze({ provider: "bigmodel", url: "https://open.bigmodel.cn/api/paas/v4/models" }),
]);

/** Per-target timeout in milliseconds. */
export const PROXY_PROBE_TIMEOUT_MS = 5_000;

/** DNS never produced an address (a proxy host that does not resolve lands here too). */
const DNS_CODES = new Set(["ENOTFOUND", "EAI_AGAIN"]);

/** Something on the path refused the connection at the TCP level — classically a dead proxy port. */
const REFUSED_CODES = new Set(["ECONNREFUSED"]);

/**
 * TLS handshake or certificate failures, which an intercepting proxy with an untrusted CA
 * produces. Node spells these either as an `ERR_TLS_*` / `ERR_SSL_*` code or as one of
 * OpenSSL's verification names; a code outside both forms is reported as a plain network
 * failure rather than guessed at.
 */
const TLS_CODES = new Set([
  "CERT_HAS_EXPIRED",
  "CERT_NOT_YET_VALID",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
]);

/**
 * The `code` of every error in a `cause` chain, outermost first. undici wraps the real
 * fault — `TypeError: fetch failed` on the outside, the socket or resolver error
 * underneath — so the diagnosis is never on the error that was thrown. The depth cap
 * guards against a chain that loops back on itself.
 */
function errorCodeChain(err: unknown): string[] {
  const codes: string[] = [];
  const seen = new Set<object>();
  const walk = (node: unknown, depth: number): void => {
    if (!(node instanceof Error) || depth >= 8 || seen.has(node)) return;
    seen.add(node);
    const { code } = node as { code?: unknown };
    if (typeof code === "string") codes.push(code);
    if (node instanceof AggregateError) {
      for (const one of node.errors) walk(one, depth + 1);
    }
    walk(node.cause, depth + 1);
  };
  walk(err, 0);
  return codes;
}

/** One probe attempt: the status an answer came back with, or the error thrown when none did. */
export type ProxyProbeAttempt = { status: number } | { error: unknown };

/**
 * Classifies one attempt: any HTTP status is `reachable`; an outermost `TimeoutError` or
 * `AbortError` is `timeout`; otherwise the first recognized error code in depth-first
 * `errorCodeChain` traversal selects `dns`, `refused`, or `tls`, falling back to `network`.
 */
export function classifyProxyProbe(attempt: ProxyProbeAttempt): ProxyProbeOutcome {
  if ("status" in attempt) return "reachable";
  const { error } = attempt;
  // The timeout is our own abort, and it surfaces as a TimeoutError on the OUTERMOST error.
  // Deliberately not looked for down the chain: undici reports a proxy that refuses the
  // CONNECT tunnel as an AbortError nested under "fetch failed", and that is a refusal to
  // carry the request, not a host that took too long.
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
    return "timeout";
  }
  for (const code of errorCodeChain(error)) {
    if (DNS_CODES.has(code)) return "dns";
    if (REFUSED_CODES.has(code)) return "refused";
    if (TLS_CODES.has(code) || code.startsWith("ERR_TLS_") || code.startsWith("ERR_SSL_")) {
      return "tls";
    }
  }
  return "network";
}

async function probeTarget(
  target: ProxyProbeTarget,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<ProxyProbeResult> {
  const startedAt = performance.now();
  const elapsedMs = () => Math.round(performance.now() - startedAt);
  try {
    const res = await fetchImpl(target.url, {
      method: "GET",
      // Never follow redirects off the allowlisted host: a 3xx reply from the target itself
      // already proves reachability and keeps status/latency scoped to that host.
      redirect: "manual",
      // No Authorization, no x-api-key, no environment fallback: this probe is
      // unauthenticated by design.
      headers: { accept: "application/json", "user-agent": userAgent() },
      signal: AbortSignal.timeout(timeoutMs),
    });
    // fetch settles when the response HEAD arrives; the body is never read.
    const ms = elapsedMs();
    // Releases the connection instead of leaving it draining in the background.
    await res.body?.cancel().catch(() => {});
    return {
      provider: target.provider,
      url: target.url,
      outcome: classifyProxyProbe({ status: res.status }),
      ms,
      status: res.status,
    };
  } catch (err) {
    return {
      provider: target.provider,
      url: target.url,
      outcome: classifyProxyProbe({ error: err }),
      ms: elapsedMs(),
    };
  }
}

/** The target a provider id names, or `null` when the id is not one of the fixed set. */
export function proxyProbeTarget(provider: string): ProxyProbeTarget | null {
  return PROXY_PROBE_TARGETS.find((t) => t.provider === provider) ?? null;
}

export interface ProxyProbeOptions {
  /** Injection point for tests; defaults to global `fetch`, which uses the active proxy dispatcher. */
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

/**
 * Probes one allowlisted provider by id over the process outbound path, returning `null`
 * when `provider` is not in `PROXY_PROBE_TARGETS`. Never throws on transport failures.
 */
export async function probeProxyReachability(
  provider: string,
  options: ProxyProbeOptions = {},
): Promise<ProxyProbeResult | null> {
  const canonical = proxyProbeTarget(provider);
  if (canonical === null) return null;
  return probeTarget(
    canonical,
    options.fetchImpl ?? fetch,
    options.timeoutMs ?? PROXY_PROBE_TIMEOUT_MS,
  );
}

/**
 * Probes one canonical target from `PROXY_PROBE_TARGETS` over the process outbound path.
 * Rejects non-allowlisted targets with `RangeError` before issuing any network request;
 * transport failures (including timeout) are returned as an outcome rather than thrown.
 */
export async function probeProxyReachabilityOf(
  target: ProxyProbeTarget,
  options: ProxyProbeOptions = {},
): Promise<ProxyProbeResult> {
  const canonical = proxyProbeTarget(target.provider);
  if (canonical === null || canonical.url !== target.url) {
    throw new RangeError(`Unknown proxy probe target: ${target.provider}`);
  }
  return probeTarget(
    canonical,
    options.fetchImpl ?? fetch,
    options.timeoutMs ?? PROXY_PROBE_TIMEOUT_MS,
  );
}
