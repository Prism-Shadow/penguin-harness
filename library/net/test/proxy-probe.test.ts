/**
 * Unit tests for `proxy-probe`:
 * - `proxyProbeTarget` resolves fixed allowlist providers and returns `null` for unknown ids.
 * - `classifyProxyProbe` treats any HTTP status as `reachable` and maps outermost timeouts,
 *   DNS, TCP refusal, TLS codes, and nested CONNECT tunnel refusals to their exact outcomes.
 * - `probeProxyReachabilityOf` issues one unauthenticated GET with `user-agent` and never throws.
 */
import { describe, expect, it } from "vitest";
import {
  PROXY_PROBE_TARGETS,
  classifyProxyProbe,
  probeProxyReachabilityOf,
  proxyProbeTarget,
} from "../src/proxy-probe.js";

function fetchFailed(code: string): TypeError {
  return new TypeError("fetch failed", {
    cause: Object.assign(new Error(`transport ${code}`), { code }),
  });
}

describe("proxy-probe", () => {
  it("resolves known providers and rejects unknown ones", () => {
    for (const target of PROXY_PROBE_TARGETS) {
      expect(proxyProbeTarget(target.provider)).toEqual(target);
    }
    expect(proxyProbeTarget("https://169.254.169.254/latest/meta-data")).toBeNull();
  });

  it("classifies HTTP answers and transport failures", () => {
    const timedOut = Object.assign(new Error("aborted due to timeout"), { name: "TimeoutError" });
    const tunnelRefused = new TypeError("fetch failed", {
      cause: Object.assign(new Error("Proxy response (403) !== 200 when HTTP Tunneling"), {
        name: "AbortError",
        code: "UND_ERR_ABORTED",
      }),
    });

    expect(classifyProxyProbe({ status: 401 })).toBe("reachable");
    expect(classifyProxyProbe({ status: 503 })).toBe("reachable");
    expect(classifyProxyProbe({ error: timedOut })).toBe("timeout");
    expect(classifyProxyProbe({ error: fetchFailed("ENOTFOUND") })).toBe("dns");
    expect(classifyProxyProbe({ error: fetchFailed("ECONNREFUSED") })).toBe("refused");
    expect(classifyProxyProbe({ error: fetchFailed("DEPTH_ZERO_SELF_SIGNED_CERT") })).toBe("tls");
    expect(classifyProxyProbe({ error: fetchFailed("ERR_TLS_CERT_ALTNAME_INVALID") })).toBe("tls");
    expect(classifyProxyProbe({ error: fetchFailed("ENETUNREACH") })).toBe("network");
    expect(classifyProxyProbe({ error: tunnelRefused })).toBe("network");
  });

  it("probes one target without credentials and never throws on transport failure", async () => {
    const target = proxyProbeTarget("openai")!;
    const calls: Array<{ url: string; method?: string; headers: Headers }> = [];
    const reachable = await probeProxyReachabilityOf(target, {
      fetchImpl: async (input, init) => {
        calls.push({
          url: String(input),
          method: init?.method,
          headers: new Headers(init?.headers),
        });
        return new Response("{}", { status: 401 });
      },
    });
    expect(reachable.outcome).toBe("reachable");
    expect(reachable.status).toBe(401);
    expect(reachable.ms).toBeGreaterThanOrEqual(0);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(target.url);
    expect(calls[0]!.method).toBe("GET");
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
