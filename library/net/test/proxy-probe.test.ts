/**
 * Unit tests for `proxy-probe`:
 * - `proxyProbeTarget` and `probeProxyReachability` enforce the fixed allowlist and reject
 *   unknown provider IDs or tampered target URLs without issuing any network request.
 * - `classifyProxyProbe` treats any HTTP status (including 3xx) as `reachable`, traverses
 *   `AggregateError` entries, and maps outermost timeouts, DNS, TCP refusal, TLS codes, and
 *   nested CONNECT tunnel refusals to their exact outcomes.
 * - `probeProxyReachabilityOf` issues one unauthenticated GET with `redirect: "manual"` and
 *   `user-agent`, counts a 3xx redirect as `reachable` without following it, and returns
 *   transport failures as outcomes.
 */
import { describe, expect, it } from "vitest";
import {
  PROXY_PROBE_TARGETS,
  classifyProxyProbe,
  probeProxyReachability,
  probeProxyReachabilityOf,
  proxyProbeTarget,
} from "../src/proxy-probe.js";

function fetchFailed(code: string): TypeError {
  return new TypeError("fetch failed", {
    cause: Object.assign(new Error(`transport ${code}`), { code }),
  });
}

describe("proxy-probe", () => {
  it("resolves known providers and rejects unknown ones or tampered URLs without fetching", async () => {
    expect(Object.isFrozen(PROXY_PROBE_TARGETS)).toBe(true);
    for (const target of PROXY_PROBE_TARGETS) {
      expect(Object.isFrozen(target)).toBe(true);
      expect(proxyProbeTarget(target.provider)).toEqual(target);
    }
    expect(proxyProbeTarget("https://169.254.169.254/latest/meta-data")).toBeNull();

    let called = 0;
    const guardFetch: typeof fetch = async () => {
      called += 1;
      return new Response("{}", { status: 200 });
    };

    expect(await probeProxyReachability("unknown", { fetchImpl: guardFetch })).toBeNull();
    await expect(
      probeProxyReachabilityOf(
        { provider: "openai", url: "https://evil.invalid/v1/models" },
        { fetchImpl: guardFetch },
      ),
    ).rejects.toThrow(RangeError);
    expect(called).toBe(0);
  });

  it("classifies HTTP answers, nested causes, and AggregateError entries", () => {
    const timedOut = Object.assign(new Error("aborted due to timeout"), { name: "TimeoutError" });
    const tunnelRefused = new TypeError("fetch failed", {
      cause: Object.assign(new Error("Proxy response (403) !== 200 when HTTP Tunneling"), {
        name: "AbortError",
        code: "UND_ERR_ABORTED",
      }),
    });
    const aggregateRefused = new TypeError("fetch failed", {
      cause: new AggregateError([
        Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:443"), { code: "ECONNREFUSED" }),
      ]),
    });

    expect(classifyProxyProbe({ status: 302 })).toBe("reachable");
    expect(classifyProxyProbe({ status: 401 })).toBe("reachable");
    expect(classifyProxyProbe({ status: 503 })).toBe("reachable");
    expect(classifyProxyProbe({ error: timedOut })).toBe("timeout");
    expect(classifyProxyProbe({ error: fetchFailed("ENOTFOUND") })).toBe("dns");
    expect(classifyProxyProbe({ error: fetchFailed("ECONNREFUSED") })).toBe("refused");
    expect(classifyProxyProbe({ error: aggregateRefused })).toBe("refused");
    expect(classifyProxyProbe({ error: fetchFailed("DEPTH_ZERO_SELF_SIGNED_CERT") })).toBe("tls");
    expect(classifyProxyProbe({ error: fetchFailed("ERR_TLS_CERT_ALTNAME_INVALID") })).toBe("tls");
    expect(classifyProxyProbe({ error: fetchFailed("ENETUNREACH") })).toBe("network");
    expect(classifyProxyProbe({ error: tunnelRefused })).toBe("network");
  });

  it("probes with redirect: manual, no credentials, and returns transport failures as outcomes", async () => {
    const target = proxyProbeTarget("openai")!;
    const calls: Array<{
      url: string;
      method?: string;
      redirect?: RequestInit["redirect"];
      headers: Headers;
    }> = [];
    const redirected = await probeProxyReachability("openai", {
      fetchImpl: async (input, init) => {
        calls.push({
          url: String(input),
          method: init?.method,
          redirect: init?.redirect,
          headers: new Headers(init?.headers),
        });
        return new Response(null, { status: 302, headers: { location: "https://other.invalid/" } });
      },
    });
    expect(redirected?.outcome).toBe("reachable");
    expect(redirected?.status).toBe(302);
    expect(redirected?.ms).toBeGreaterThanOrEqual(0);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(target.url);
    expect(calls[0]!.method).toBe("GET");
    expect(calls[0]!.redirect).toBe("manual");
    expect(calls[0]!.headers.get("authorization")).toBeNull();
    expect(calls[0]!.headers.get("user-agent")).toMatch(/PenguinHarness/i);

    const refused = await probeProxyReachabilityOf(target, {
      fetchImpl: async () => {
        throw fetchFailed("ECONNREFUSED");
      },
    });
    expect(refused.outcome).toBe("refused");
    expect(refused.status).toBeUndefined();
  });
});
