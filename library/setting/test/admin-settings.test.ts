/**
 * Admin server settings, as the admin page reads and writes them through /api/admin/settings —
 * the route group this package owns, mounted standalone over a real SQLite settings repo.
 *
 * - Given a non-admin, every settings route answers 403, and nothing is written.
 * - Given no stored rows, the settings read as their defaults: both proxy switches on, no
 *   explicit address, company mode off, the default upload limits.
 * - Given the legacy single proxy switch stored off, both switches read off, and setting one
 *   of them writes only its own key.
 * - A PUT persists each proxy switch independently and echoes the full settings.
 * - A PUT changes only the fields it names; an empty PUT changes nothing.
 * - A PUT carrying any invalid field is refused and writes none of its fields (the PUT is
 *   atomic across the switches, the address and the upload limits).
 * - The proxy address is stored and echoed in its normalized form; a bad one is refused as
 *   `invalid_proxy_url`; empty, blank and null clear it back to the environment.
 * - Upload limits: a valid pair persists and is what the repo reads per request; a value
 *   outside the range is refused as `invalid_attachment_limit`; the range's extremes are
 *   accepted; the total may not sit below the per-file cap, checked against the effective
 *   pair after the write.
 * - A probe of an id outside the injected list is a 404 that reaches no network.
 *
 * The reachability probe's own behavior (classification, and one credential-free request to
 * exactly the listed URL) is the server's proxy-probe service; its cases stay with the server
 * suite. Here the probe ports are stubs, which is all the route itself needs.
 */
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { wire } from "@prismshadow/penguin-core/kernel";
import { handleError } from "@prismshadow/penguin-library-http/errors";
import type {
  ProxyProbeProvider,
  ProxyProbeTargetDto,
  ServerSettings,
  ServerSettingsResponse,
} from "../src/types.js";
import { ServerSettingsRepo } from "../src/repos/server-settings.js";
import { adminSettingsRoutes } from "../src/admin-settings-routes.js";
import {
  DEFAULT_ATTACHMENT_MAX_MB,
  DEFAULT_ATTACHMENT_TOTAL_MB,
  MAX_ATTACHMENT_MB,
  MIN_ATTACHMENT_MB,
} from "../src/attachment-limits.js";
import { asUser, makeTempRoot, removeTempRoot, userRow } from "./helpers.js";

/** The fixed probe target list, as the server's proxy-probe service would supply it. */
const PROBE_TARGETS: (ProxyProbeTargetDto & { provider: ProxyProbeProvider })[] = [
  { provider: "openai", url: "https://api.openai.com/v1/models" },
  { provider: "deepseek", url: "https://api.deepseek.com/v1/models" },
];

/**
 * The normalizer port as the server's own behaves (net/proxy.ts): trimmed, http(s) as it is,
 * bare host[:port] read as http://, everything else unable to normalize (null) — the route
 * refuses a null with `invalid_proxy_url` and stores only what normalized.
 */
function normalizeProxy(value: string): string | null {
  const trimmed = value.trim();
  if (/^https?:\/\//.test(trimmed)) return trimmed;
  return /^[^/\s]+(:\d+)?$/.test(trimmed) ? `http://${trimmed}` : null;
}

/** One app per describe: the routes over a real SQLite settings repo, plus one probe recorder. */
async function mount() {
  const root = await makeTempRoot();
  const db = openDatabase(":memory:");
  const repo = wireRepo(db);
  const probes: string[] = [];
  const proxied: unknown[] = [];
  const app = new Hono();
  app.onError(handleError);
  app.use("*", asUser(userRow("admin", true)));
  app.route(
    "/api/admin/settings",
    adminSettingsRoutes({
      proxyControl: (settings) => proxied.push(settings),
      serverSettingsRepo: repo,
      normalizeProxyUrl: normalizeProxy,
      proxyProbeTargets: PROBE_TARGETS,
      proxyProbeTarget: (provider) =>
        PROBE_TARGETS.find((target) => target.provider === provider) ?? null,
      probeProxyReachabilityOf: async (target) => {
        probes.push(target.provider);
        return { provider: target.provider, url: target.url, outcome: "reachable" as const, ms: 1 };
      },
    }),
  );
  return {
    root,
    repo,
    app,
    probes,
    proxied,
    /** The same ports as the main mount, for a second app with a different user. */
    repoAsDeps: () => ({
      proxyControl: (settings: unknown) => proxied.push(settings),
      serverSettingsRepo: repo,
      normalizeProxyUrl: normalizeProxy,
      proxyProbeTargets: PROBE_TARGETS,
      proxyProbeTarget: (provider: string) =>
        PROBE_TARGETS.find((target) => target.provider === provider) ?? null,
      probeProxyReachabilityOf: async (target: (typeof PROBE_TARGETS)[number]) => {
        probes.push(target.provider);
        return { provider: target.provider, url: target.url, outcome: "reachable" as const, ms: 1 };
      },
    }),
    close: () => {
      db.close();
      return removeTempRoot(root);
    },
  };
}

// The repo is a @Component with one @Use'd port; wire() stands in for the module tree.
function wireRepo(db: import("node:sqlite").DatabaseSync): ServerSettingsRepo {
  return wire(ServerSettingsRepo, { db });
}

describe("admin server settings", () => {
  let t: Awaited<ReturnType<typeof mount>>;

  beforeEach(async () => {
    t = await mount();
  });
  afterEach(async () => {
    await t.close();
  });

  const getSettings = async (): Promise<ServerSettings> => {
    const res = await t.app.request("/api/admin/settings");
    expect(res.status).toBe(200);
    return ((await res.json()) as ServerSettingsResponse).settings;
  };
  const put = (body: unknown) =>
    t.app.request("/api/admin/settings", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const errorCode = async (res: Response) =>
    ((await res.json()) as { error: { code: string } }).error.code;

  it("a non-admin gets 403 from every settings and probe route, and writes nothing", async () => {
    const app = new Hono();
    app.onError(handleError);
    app.use("*", asUser(userRow("norm", false)));
    app.route("/api/admin/settings", adminSettingsRoutes({ ...t.repoAsDeps() }));
    expect((await app.request("/api/admin/settings")).status).toBe(403);
    expect(
      (
        await app.request("/api/admin/settings", {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ proxyForApp: false }),
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await app.request("/api/admin/settings", {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ attachmentMaxMb: 1 }),
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await app.request("/api/admin/settings", {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ terminalMaxOpen: 3, browserMaxOpen: 4 }),
        })
      ).status,
    ).toBe(403);
    // The probe reaches the network on the server's behalf, so it sits behind the same gate,
    // and so does the list of what it would reach.
    expect((await app.request("/api/admin/settings/proxy-probe")).status).toBe(403);
    expect(
      (await app.request("/api/admin/settings/proxy-probe/openai", { method: "POST" })).status,
    ).toBe(403);
    const settings = await getSettings();
    expect(settings.proxyForApp).toBe(true);
    expect(settings.attachmentMaxMb).toBe(DEFAULT_ATTACHMENT_MAX_MB);
  });

  it("persists each resource limit independently and validates the whole update before writing", async () => {
    expect((await put({ terminalMaxOpen: 8 })).status).toBe(200);
    expect(await getSettings()).toMatchObject({ terminalMaxOpen: 8, browserMaxOpen: 20 });
    for (const invalid of [null, 0, -1, 1.5, "9", Number.MAX_SAFE_INTEGER + 1]) {
      const rejected = await put({ terminalMaxOpen: 2, browserMaxOpen: invalid });
      expect(rejected.status).toBe(400);
      expect(await errorCode(rejected)).toBe("invalid_resource_limit");
      expect(await getSettings()).toMatchObject({ terminalMaxOpen: 8, browserMaxOpen: 20 });
    }
    expect((await put({ browserMaxOpen: 7 })).status).toBe(200);
    expect(await getSettings()).toMatchObject({ terminalMaxOpen: 8, browserMaxOpen: 7 });
  });

  it("with no stored rows, the settings read as their defaults", async () => {
    expect(await getSettings()).toMatchObject({
      proxyForApp: true,
      proxyForAgent: true,
      proxyUrl: null,
      terminalMaxOpen: 12,
      browserMaxOpen: 20,
      // Company mode is the one switch that starts off: an admin opts the server into it.
      companyMode: false,
      attachmentMaxMb: DEFAULT_ATTACHMENT_MAX_MB,
      attachmentTotalMb: DEFAULT_ATTACHMENT_TOTAL_MB,
    });
  });

  it("a legacy single proxy switch set off turns both switches off until each is set", async () => {
    // The single switch shipped only on unreleased main (#225): a deployment that had
    // toggled it off keeps that choice for both new switches, with no migration — the legacy
    // key is read as a fallback, never rewritten.
    t.repo.set("use_system_proxy", "false");
    expect(await getSettings()).toMatchObject({ proxyForApp: false, proxyForAgent: false });
    // Setting one new switch writes only its own key: the other still follows the legacy one.
    await put({ proxyForApp: true });
    expect(await getSettings()).toMatchObject({ proxyForApp: true, proxyForAgent: false });
    expect(t.repo.get("use_system_proxy")).toBe("false");
  });

  it("a PUT persists each proxy switch independently and echoes the full settings", async () => {
    const appOff = await put({ proxyForApp: false });
    expect(appOff.status).toBe(200);
    expect(((await appOff.json()) as ServerSettingsResponse).settings).toMatchObject({
      proxyForApp: false,
      proxyForAgent: true,
    });
    expect((await put({ proxyForAgent: false })).status).toBe(200);
    expect(await getSettings()).toMatchObject({ proxyForApp: false, proxyForAgent: false });
  });

  it("a PUT changes only the fields it names", async () => {
    await put({ proxyForApp: false, proxyForAgent: false });
    // An empty PUT is a no-op that still answers with the current settings.
    const noop = await put({});
    expect(noop.status).toBe(200);
    expect(((await noop.json()) as ServerSettingsResponse).settings.proxyForApp).toBe(false);
    // Address only: the switches keep their values…
    await put({ proxyUrl: "proxy.corp.example:8080" });
    expect(await getSettings()).toMatchObject({
      proxyForApp: false,
      proxyForAgent: false,
      proxyUrl: "http://proxy.corp.example:8080",
    });
    // …and switches only: the address keeps its value.
    await put({ proxyForApp: true, proxyForAgent: true });
    expect(await getSettings()).toMatchObject({
      proxyForApp: true,
      proxyForAgent: true,
      proxyUrl: "http://proxy.corp.example:8080",
    });
  });

  it.each([
    ["a non-boolean app switch", { proxyForApp: "on" }],
    ["a non-boolean agent switch", { proxyForAgent: 1 }],
    [
      "a bad address beside valid switches",
      { proxyForApp: false, proxyForAgent: false, proxyUrl: "not a proxy" },
    ],
    ["a bad upload limit beside a valid switch", { proxyForApp: false, attachmentMaxMb: 999999 }],
  ])("a PUT carrying %s is refused and writes none of its fields", async (_case, body) => {
    const before = await getSettings();
    expect((await put(body)).status).toBe(400);
    expect(await getSettings()).toEqual(before);
  });

  it("stores and echoes the proxy address in its normalized form", async () => {
    // Bare host[:port] shorthand is read as http://; the unit suite covers the rest of the forms.
    const res = await put({ proxyUrl: "  proxy.corp.example:8080 " });
    expect(res.status).toBe(200);
    expect(((await res.json()) as ServerSettingsResponse).settings.proxyUrl).toBe(
      "http://proxy.corp.example:8080",
    );
    expect((await getSettings()).proxyUrl).toBe("http://proxy.corp.example:8080");
  });

  it("refuses a bad proxy address as invalid_proxy_url and keeps the stored one", async () => {
    await put({ proxyUrl: "http://proxy.corp.example:8080" });
    // The normalizer is an injected port, so what "bad" means here is whatever it refuses:
    // the route's contract is never storing an un-normalized value.
    for (const bad of ["socks4://proxy.corp.example:1080", "not a proxy", 42]) {
      const res = await put({ proxyUrl: bad });
      expect(res.status, String(bad)).toBe(400);
      expect(await errorCode(res)).toBe("invalid_proxy_url");
    }
    expect((await getSettings()).proxyUrl).toBe("http://proxy.corp.example:8080");
  });

  it("clears the address back to the environment with an empty, blank or null value", async () => {
    for (const clear of ["", "   ", null]) {
      await put({ proxyUrl: "http://proxy.corp.example:8080" });
      const res = await put({ proxyUrl: clear });
      expect(res.status).toBe(200);
      expect(((await res.json()) as ServerSettingsResponse).settings.proxyUrl).toBeNull();
      expect((await getSettings()).proxyUrl).toBeNull();
    }
  });

  it("a valid pair of upload limits persists and is what the repo reads per request", async () => {
    const res = await put({ attachmentMaxMb: 25, attachmentTotalMb: 40 });
    expect(res.status).toBe(200);
    expect(((await res.json()) as ServerSettingsResponse).settings).toMatchObject({
      attachmentMaxMb: 25,
      attachmentTotalMb: 40,
    });
    // The repo is what the validators and the body cap read per request: the response echoing
    // the right number would not prove the server uses it.
    expect(t.repo.getAttachmentLimitsMb()).toEqual({
      attachmentMaxMb: 25,
      attachmentTotalMb: 40,
    });
  });

  it("refuses an upload limit outside the range as invalid_attachment_limit", async () => {
    // 102400 is "100GB" typed into a MB field — the case the bounds exist for. Zero, a
    // negative, a fraction and a string are the other ways a form can produce nonsense.
    for (const bad of [102400, MAX_ATTACHMENT_MB + 1, 0, -5, 1.5, "100", null]) {
      const res = await put({ attachmentMaxMb: bad });
      expect(res.status, JSON.stringify(bad)).toBe(400);
      expect(await errorCode(res)).toBe("invalid_attachment_limit");
    }
    expect((await getSettings()).attachmentMaxMb).toBe(DEFAULT_ATTACHMENT_MAX_MB);
  });

  it("accepts both extremes of the upload-limit range", async () => {
    expect(
      (await put({ attachmentMaxMb: MIN_ATTACHMENT_MB, attachmentTotalMb: MIN_ATTACHMENT_MB }))
        .status,
    ).toBe(200);
    expect(
      (await put({ attachmentMaxMb: MAX_ATTACHMENT_MB, attachmentTotalMb: MAX_ATTACHMENT_MB }))
        .status,
    ).toBe(200);
    expect((await getSettings()).attachmentMaxMb).toBe(MAX_ATTACHMENT_MB);
  });

  // Raising only the per-file cap past the stored total, or lowering only the total below the
  // stored cap, would leave a legal single attachment unsendable: the check reads the pair the
  // write would leave, not just the body.
  it.each([
    ["the body pairs a total below its cap", null, { attachmentMaxMb: 50, attachmentTotalMb: 20 }],
    ["the cap rises past the stored total", [10, 12], { attachmentMaxMb: 100 }],
    ["the total drops below the stored cap", [10, 12], { attachmentTotalMb: 5 }],
  ] as const)("refuses a total below the per-file cap when %s", async (_case, stored, body) => {
    if (stored !== null) await put({ attachmentMaxMb: stored[0], attachmentTotalMb: stored[1] });
    const before = await getSettings();
    const res = await put(body);
    expect(res.status).toBe(400);
    expect(await errorCode(res)).toBe("invalid_attachment_limit");
    expect(await getSettings()).toEqual(before);
  });

  it("answers 404 to a provider id outside the injected list, and reaches no network", async () => {
    for (const provider of ["evil", "openai/../evil", "https://evil.example", "OPENAI", ""]) {
      const res = await t.app.request(
        `/api/admin/settings/proxy-probe/${encodeURIComponent(provider)}`,
        { method: "POST" },
      );
      expect(res.status, provider).toBe(404);
    }
    expect(t.probes).toEqual([]);
  });
});
