/**
 * The reachability probe behind the admin settings page: how an outcome is named by what came
 * back, and that probing each listed target makes one credential-free request to exactly the
 * listed URL.
 *
 * The settings routes themselves (the switches, the address, the upload limits, the 403s) moved
 * with the package that owns them: library/setting/test/admin-settings.test.ts, mounted
 * standalone over a real settings repo. What stays here needs the assembled server: the
 * probe's own service, and its fixed target list.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ProxyProbeDto,
  ProxyProbeResponse,
  ProxyProbeTargetsResponse,
} from "../src/api/types.js";
import { classifyProxyProbe } from "@prismshadow/penguin-library-net";
import { fetchFailed, stubFetch } from "./fixtures/fetch.js";
import { apiClient, createTestApp, loginAdmin } from "./helpers.js";
import type { TestApp } from "./helpers.js";

describe("admin server settings — reachability probe", () => {
  let t: TestApp;
  let admin: ReturnType<typeof apiClient>;

  beforeAll(async () => {
    t = await createTestApp();
    admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
  });
  afterAll(async () => {
    await t.cleanup();
  });
  beforeEach(() => {
    t.deps.db.exec("DELETE FROM server_settings");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const timedOut = Object.assign(new Error("aborted due to timeout"), { name: "TimeoutError" });
  // A proxy that refuses the CONNECT tunnel arrives as an AbortError NESTED under "fetch
  // failed": a refusal to carry the request, not a host that took too long.
  const tunnelRefused = new TypeError("fetch failed", {
    cause: Object.assign(new Error("Proxy response (403) !== 200 when HTTP Tunneling"), {
      name: "AbortError",
      code: "UND_ERR_ABORTED",
    }),
  });

  it("names a probe outcome by what came back", () => {
    // The probe carries no credential, so a rejection is the expected answer — and an answer
    // is the whole proof: the name resolved, TCP connected, TLS completed, the host replied.
    const cases = [
      ["an HTTP 401", { status: 401 }, "reachable"],
      ["an HTTP 503", { status: 503 }, "reachable"],
      ["our own timeout", { error: timedOut }, "timeout"],
      ["ENOTFOUND", { error: fetchFailed("ENOTFOUND") }, "dns"],
      ["ECONNREFUSED", { error: fetchFailed("ECONNREFUSED") }, "refused"],
      ["a self-signed cert", { error: fetchFailed("DEPTH_ZERO_SELF_SIGNED_CERT") }, "tls"],
      ["a cert name mismatch", { error: fetchFailed("ERR_TLS_CERT_ALTNAME_INVALID") }, "tls"],
      ["ENETUNREACH", { error: fetchFailed("ENETUNREACH") }, "network"],
      ["a refused CONNECT tunnel", { error: tunnelRefused }, "network"],
    ] as const;
    for (const [label, attempt, outcome] of cases) {
      expect(classifyProxyProbe(attempt), label).toBe(outcome);
    }
  });

  it("probes each listed target once, without a credential, at exactly the listed URL", async () => {
    const listed = (await (
      await admin.get("/api/admin/settings/proxy-probe")
    ).json()) as ProxyProbeTargetsResponse;
    expect(listed.targets.map((target) => target.provider)).toContain("deepseek");

    // Every provider key the process could reach for is present, so "no credential is sent"
    // is a claim about the code rather than about an empty environment.
    for (const key of [
      "OPENAI_API_KEY",
      "ANTHROPIC_API_KEY",
      "GEMINI_API_KEY",
      "DEEPSEEK_API_KEY",
      "ZAI_API_KEY",
    ]) {
      vi.stubEnv(key, `secret-${key}`);
    }
    const fake = stubFetch((call) => {
      // One dead target proves the others are reported independently rather than as a batch.
      if (call.url.includes("deepseek")) throw fetchFailed("ECONNREFUSED");
      return new Response("{}", { status: 401 });
    });

    // One call per provider, the way the page fires them: each answer renders as it lands.
    const probes: ProxyProbeDto[] = [];
    for (const target of listed.targets) {
      const res = await admin.post(`/api/admin/settings/proxy-probe/${target.provider}`);
      expect(res.status).toBe(200);
      probes.push(((await res.json()) as ProxyProbeResponse).probe);
    }

    // Each answer names its own target, so a row cannot be filled from another's result.
    expect(probes.map((p) => [p.provider, p.url])).toEqual(
      listed.targets.map((target) => [target.provider, target.url]),
    );
    for (const probe of probes) {
      expect(probe.outcome).toBe(probe.provider === "deepseek" ? "refused" : "reachable");
      expect(probe.ms).toBeGreaterThanOrEqual(0);
    }
    // What was listed is exactly what was fetched, over https, and not one credential rides
    // along under any header name or in the query string.
    expect(fake.calls.map((call) => call.url)).toEqual(listed.targets.map((target) => target.url));
    for (const call of fake.calls) {
      expect(call.url.startsWith("https://")).toBe(true);
      const sent = `${call.url} ${[...call.headers].map(([k, v]) => `${k}: ${v}`).join(" ")}`;
      expect(sent).not.toContain("secret-");
      expect(call.headers.get("authorization")).toBeNull();
    }
  });
});
