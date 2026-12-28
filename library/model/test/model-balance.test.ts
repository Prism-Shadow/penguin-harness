/**
 * Group balances: what the reader speaks, and what the balance route answers on the wire.
 *
 * - `ModelBalances` serves a cached answer for 60 s per Project, group and endpoint, shares one
 *   vendor call between readers asking at the same time, asks again on force and when the
 *   group's key changes.
 * - A vendor is asked only while the group's requests go to the vendor's own origin. Given a
 *   group on any other address — another host, port or scheme, a look-alike, something that is no
 *   URL, or none known — nobody is called and the answer says so, a cached reading included;
 *   given the vendor's origin in another spelling or on another path, it is asked as before.
 * - The readers turn each vendor's documented reply into a small reading: micro-yuan kept to
 *   every stated digit, DeepSeek's first currency the headline with the others riding along,
 *   Penguin Go's ledger integers converted exactly whatever the display currency says — and a
 *   reply without a figure the reader can vouch for is no reading at all.
 * - The route asks the vendor endpoint the catalog's `balance` descriptor names, with the
 *   group's key — never a model's own — and answers with the reading or a typed failure —
 *   never the key, never the vendor's own text. Penguin Go is read at the configured origin.
 *
 * The vendors are stood in for at the wire: `fetch` is stubbed, which is the call the reader
 * really makes, so the URL, the Bearer header and each vendor's documented reply shape are all
 * exercised. The store here is a fake standing in for the config port; the environment
 * fallback rules live in the config service the server binds, and stay with the server suite.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { handleError, HttpError } from "@prismshadow/penguin-library-http/errors";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import {
  BALANCE_CACHE_MS,
  ModelBalances,
  microToDecimal,
  readBalance,
} from "../src/model-balance.js";
import type { ModelBalanceDeps } from "../src/model-balance.js";
import type { ModelBalanceResponse } from "../src/model.js";
import { modelsRoutes } from "../src/models-routes.js";
import type { ModelsRouteDeps } from "../src/models-routes.js";
import { jsonResponse, stubFetch } from "./fixtures/fetch.js";
import {
  FakeChannels,
  fakeConfigStore,
  fakeSessions,
  RecordingAccess,
  testUser,
} from "./routes-helpers.js";

const TOKENDANCE_URL = "https://tokendance.space/portal/api/v1/user/balance";
const DEEPSEEK_URL = "https://api.deepseek.com/user/balance";

/** Where each vendor's own group sends its requests, as a new Project stores it or MMSP defaults it. */
const VENDOR_BASE_URL: Record<string, string> = {
  tokendance: "https://tokendance.space/gateway/v1",
  deepseek: "https://api.deepseek.com",
  "penguin-go": "https://go.penguin.ooo/api/v1",
};
/** The group's key on the vendor's own address. */
const atVendor = (provider: string, apiKey: string | undefined) => ({
  ...(apiKey !== undefined ? { apiKey } : {}),
  ...(VENDOR_BASE_URL[provider] !== undefined ? { baseUrl: VENDOR_BASE_URL[provider] } : {}),
});

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

/** TokenDance's documented reply (https://tokendance.space/docs/open-api), in micro-yuan. */
const TOKENDANCE_REPLY = {
  balance: { credits: 58000000, credits_used: 57837189, balance: 162811 },
};

/** DeepSeek's documented reply, with a second currency riding along. */
const DEEPSEEK_REPLY = {
  is_available: true,
  balance_infos: [
    {
      currency: "CNY",
      total_balance: "110.00",
      granted_balance: "10.00",
      topped_up_balance: "100.00",
    },
    { currency: "USD", total_balance: "5.00", granted_balance: "0.00", topped_up_balance: "5.00" },
  ],
};

const KEY = "ep_go_group_secret";
const REPLY = {
  user: { username: "private-go-account" },
  balance: { units: "110000000000000", currency: "CNY", displayCurrency: "USD", amount: 15.71 },
  key: { alias: "private-key-alias" },
};

interface VendorCall {
  url: string;
  authorization: string | null;
}

/**
 * Stubs the global fetch with a stand-in for the two vendors: every call to a balance URL is
 * recorded, and `answer` decides the reply. Anything else the app fetches meanwhile is
 * refused and left out of the record.
 */
function stubVendors(answer: (url: string) => Response | Promise<Response>): VendorCall[] {
  const calls: VendorCall[] = [];
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url !== TOKENDANCE_URL && url !== DEEPSEEK_URL) throw new Error(`unexpected fetch ${url}`);
    calls.push({ url, authorization: new Headers(init?.headers).get("authorization") });
    return answer(url);
  });
  return calls;
}

describe("ModelBalances", () => {
  it("serves a cached answer for 60 s, then asks again", async () => {
    let now = 1_700_000_000_000;
    let calls = 0;
    const balances = new ModelBalances({
      connection: async (_project, provider) => atVendor(provider, "sk-td-secret-0001"),
      fetchImpl: async () => {
        calls += 1;
        return json(200, TOKENDANCE_REPLY);
      },
      clock: { now: () => new Date(now) },
    });
    await balances.read("p1", "tokendance");
    now += BALANCE_CACHE_MS - 1;
    await balances.read("p1", "tokendance");
    expect(calls).toBe(1);
    now += 1;
    await balances.read("p1", "tokendance");
    expect(calls).toBe(2);
    // Per Project: another Project's key is another account.
    await balances.read("p2", "tokendance");
    expect(calls).toBe(3);
  });

  it("shares one vendor call between readers asking at the same time", async () => {
    let calls = 0;
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const balances = new ModelBalances({
      connection: async (_project, provider) => atVendor(provider, "sk-td-secret-0001"),
      fetchImpl: async () => {
        calls += 1;
        await gate;
        return json(200, TOKENDANCE_REPLY);
      },
    });
    const both = Promise.all([
      balances.read("p1", "tokendance"),
      balances.read("p1", "tokendance"),
    ]);
    // Both reads have looked the key up and reached the vendor by now.
    await new Promise((resolve) => setTimeout(resolve, 0));
    release();
    const [a, b] = await both;
    expect(calls).toBe(1);
    expect(a).toEqual(b);
  });

  it("asks again on force, and when the group's key changes", async () => {
    let now = 1_700_000_000_000;
    let groupKey: string | undefined = "sk-td-secret-0001";
    const asked: (string | undefined)[] = [];
    const balances = new ModelBalances({
      connection: async (_project, provider) => atVendor(provider, groupKey),
      fetchImpl: async () => {
        asked.push(groupKey);
        return json(200, TOKENDANCE_REPLY);
      },
      clock: { now: () => new Date(now) },
    });
    const first = await balances.read("p1", "tokendance");
    const second = await balances.read("p1", "tokendance");
    expect(asked).toEqual(["sk-td-secret-0001"]);
    // The cached answer keeps the time it was read at.
    expect(second).toEqual(first);

    await balances.read("p1", "tokendance", true);
    expect(asked).toHaveLength(2);

    // A new authorization writes a new key: the old account's balance must not be served.
    groupKey = "sk-td-secret-0003";
    await balances.read("p1", "tokendance");
    expect(asked).toEqual(["sk-td-secret-0001", "sk-td-secret-0001", "sk-td-secret-0003"]);
  });
});

describe("whose address a group's key is sent to", () => {
  const DEEPSEEK = "https://api.deepseek.com";
  /** A DeepSeek group at `baseUrl`, and every address a request left for. */
  function groupAt(baseUrl: string | undefined) {
    const group = { apiKey: "sk-gateway-secret-0007", baseUrl };
    const asked: string[] = [];
    const balances = new ModelBalances({
      connection: async () => ({
        apiKey: group.apiKey,
        ...(group.baseUrl !== undefined ? { baseUrl: group.baseUrl } : {}),
      }),
      fetchImpl: async (input) => {
        asked.push(String(input));
        return json(200, DEEPSEEK_REPLY);
      },
    });
    return { group, asked, balances };
  }

  it.each([
    ["a company's gateway", "https://llm.corp.example/deepseek"],
    ["a local proxy", "http://127.0.0.1:4000"],
    ["the vendor's host without TLS", "http://api.deepseek.com"],
    ["the vendor's host on another port", "https://api.deepseek.com:8443"],
    ["a host that only begins like the vendor's", "https://api.deepseek.com.corp.example"],
    ["the vendor's name as a user name", "https://api.deepseek.com@llm.corp.example/v1"],
    ["something that is no URL", "api.deepseek.com"],
    ["no address the group as a whole has", undefined],
  ])("%s: nobody is asked, forced or not", async (_name, baseUrl) => {
    const { asked, balances } = groupAt(baseUrl);
    for (const force of [false, true]) {
      const answer = await balances.read("p1", "deepseek", force);
      expect(answer).toMatchObject({ ok: false, provider: "deepseek", error: "custom_base_url" });
      expect(JSON.stringify(answer)).not.toContain("sk-gateway-secret-0007");
    }
    expect(asked).toEqual([]);
  });

  it.each([
    DEEPSEEK,
    `${DEEPSEEK}/`,
    `${DEEPSEEK}/v1`,
    `${DEEPSEEK}/anthropic/`,
    `${DEEPSEEK}:443`,
    "HTTPS://API.DeepSeek.COM",
    ` ${DEEPSEEK} `,
  ])(
    "the vendor's own origin written as %j is asked at the published endpoint",
    async (baseUrl) => {
      const { asked, balances } = groupAt(baseUrl);
      expect(await balances.read("p1", "deepseek")).toMatchObject({ ok: true, amount: "110.00" });
      expect(asked).toEqual([DEEPSEEK_URL]);
    },
  );

  it("a group that moves away while a reading is cached loses it, and has it back on return", async () => {
    const { group, asked, balances } = groupAt(DEEPSEEK);
    const reading = await balances.read("p1", "deepseek");
    expect(reading.ok).toBe(true);
    group.baseUrl = "https://llm.corp.example/deepseek";
    expect(await balances.read("p1", "deepseek")).toMatchObject({ error: "custom_base_url" });
    // The gateway's own key, then the vendor's address again with the vendor's key.
    group.apiKey = "sk-gateway-secret-0008";
    expect(await balances.read("p1", "deepseek")).toMatchObject({ error: "custom_base_url" });
    group.apiKey = "sk-gateway-secret-0007";
    group.baseUrl = DEEPSEEK;
    expect(await balances.read("p1", "deepseek")).toEqual(reading);
    expect(asked).toEqual([DEEPSEEK_URL]);
  });

  it.each([undefined, "https://token.penguin.ooo", "https://go.staging.example"])(
    "Penguin Go with %j for authorization: asked at the one of its own origins the group is on",
    async (penguinGoOrigin) => {
      let baseUrl = "";
      const asked: string[] = [];
      const balances = new ModelBalances({
        connection: async () => ({ apiKey: KEY, baseUrl }),
        ...(penguinGoOrigin !== undefined ? { penguinGoOrigin } : {}),
        fetchImpl: async (input) => {
          asked.push(String(input));
          return json(200, REPLY);
        },
      });
      for (const origin of [
        "https://go.penguin.ooo",
        "https://token.penguin.ooo",
        ...(penguinGoOrigin !== undefined ? [penguinGoOrigin] : []),
      ]) {
        baseUrl = `${origin}/api/v1`;
        expect((await balances.read("p1", "penguin-go", true)).ok, origin).toBe(true);
        expect(asked.splice(0)).toEqual([`${origin}/api/me/by-key`]);
      }
      baseUrl = "https://relay.corp.example/api/v1";
      expect(await balances.read("p1", "penguin-go", true)).toMatchObject({
        ok: false,
        error: "custom_base_url",
      });
      expect(asked).toEqual([]);
    },
  );
});

describe("balance readers", () => {
  it("microToDecimal keeps every stated digit and writes at least two decimals", () => {
    expect(microToDecimal(162811)).toBe("0.162811");
    expect(microToDecimal(110_000_000)).toBe("110.00");
    expect(microToDecimal(1_500_000)).toBe("1.50");
    expect(microToDecimal(0)).toBe("0.00");
    expect(microToDecimal(-2_500_000)).toBe("-2.50");
  });

  it("TokenDance: balance.balance, as a number or a numeric string, with or without an envelope", () => {
    expect(readBalance("tokendance", TOKENDANCE_REPLY)).toEqual({
      amount: "0.162811",
      currency: "CNY",
    });
    expect(readBalance("tokendance", { data: { balance: { balance: "2000000" } } })).toEqual({
      amount: "2.00",
      currency: "CNY",
    });
    for (const body of [{}, { balance: 5 }, { balance: { balance: "lots" } }, null, "5"]) {
      expect(readBalance("tokendance", body), JSON.stringify(body)).toBeUndefined();
    }
  });

  it("DeepSeek: entries that are not a currency with a decimal amount are skipped, none left is a failure", () => {
    expect(
      readBalance("deepseek", {
        balance_infos: [
          { currency: "cny", total_balance: "1.00" },
          { currency: "USD", total_balance: "n/a" },
          { currency: "USD", total_balance: "7.25" },
        ],
      }),
    ).toEqual({ amount: "7.25", currency: "USD" });
    expect(readBalance("deepseek", { is_available: false, balance_infos: [] })).toBeUndefined();
    expect(readBalance("deepseek", { balance_infos: "none" })).toBeUndefined();
  });
});

describe("Penguin Go ledger readings", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("keeps readings at the primary and secondary origins in separate cache entries", async () => {
    const fake = stubFetch((call) =>
      jsonResponse({
        balance: {
          units: call.url.includes("token.penguin.ooo") ? "14000000000000" : "7000000000000",
          currency: "CNY",
        },
      }),
    );
    let baseUrl = "https://go.penguin.ooo/api/v1";
    const balances = new ModelBalances({ connection: async () => ({ apiKey: KEY, baseUrl }) });
    const first = await balances.read("go-cache", "penguin-go");
    expect(first).toMatchObject({ ok: true, amount: "7.00" });
    baseUrl = "https://token.penguin.ooo/api/v1";
    expect(await balances.read("go-cache", "penguin-go")).toMatchObject({
      ok: true,
      amount: "14.00",
    });
    baseUrl = "https://go.penguin.ooo/api/v1";
    expect(await balances.read("go-cache", "penguin-go")).toEqual(first);
    expect(fake.calls.map((call) => call.url)).toEqual([
      "https://go.penguin.ooo/api/me/by-key",
      "https://token.penguin.ooo/api/me/by-key",
    ]);
  });

  it.each([
    ["0", "0.00"],
    ["-2500000000000", "-2.50"],
    ["1", "0.000000000001"],
    ["9007199254740993", "9007.199254740993"],
    ["110000000000000", "110.00"],
  ])("converts ledger units %s exactly, ignoring the platform's USD display", (units, amount) => {
    expect(readBalance("penguin-go", { ...REPLY, balance: { ...REPLY.balance, units } })).toEqual({
      amount,
      currency: "CNY",
    });
  });

  it.each([
    null,
    {},
    { balance: null },
    { balance: { units: "1", currency: "USD" } },
    ...[undefined, 1, "1.5", "1e12", "NaN", ""].map((units) => ({
      balance: { currency: "CNY", units },
    })),
  ])("refuses a missing or malformed ledger balance: %j", (body) => {
    expect(readBalance("penguin-go", body)).toBeUndefined();
  });
});

/** The route group's Project, as the auth stub names it. */
const PROJECT = "default_project";

/** A config store double whose group key the case controls, each group at its vendor's address. */
function balanceConfigStore(groupKey: () => string | undefined, baseUrl?: string) {
  return fakeConfigStore({
    getGroupBalanceConnection: async (_project, provider) => ({
      ...atVendor(provider, groupKey()),
      ...(baseUrl !== undefined ? { baseUrl } : {}),
    }),
  });
}

/** One models route group behind the auth stub, wired for the balance route. */
function assembleBalance(
  opts: {
    penguinGoOrigin?: string;
    groupKey?: () => string | undefined;
    baseUrl?: string;
    access?: ModelsRouteDeps["access"];
  } = {},
) {
  const config = balanceConfigStore(opts.groupKey ?? (() => undefined), opts.baseUrl);
  const deps: ModelsRouteDeps = {
    ...(opts.penguinGoOrigin !== undefined ? { penguinGoOrigin: opts.penguinGoOrigin } : {}),
    machines: { syncConfigEverywhere: async () => {} },
    channels: new FakeChannels(),
    manager: { invalidateProjectRuntimes: () => {} },
    projectConfigService: config.store,
    access: opts.access ?? new RecordingAccess(),
    sessionsRepo: fakeSessions([]),
  };
  const app = new Hono<AppEnv>();
  app.onError(handleError);
  app.use("*", async (c, next) => {
    c.set("user", testUser("u-test"));
    await next();
  });
  app.route(`/api/projects/:projectId/models`, modelsRoutes(deps));
  return { app, config };
}

describe("GET /api/projects/:p/models/balance route", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const balancePath = (provider?: string, force = false) =>
    `/api/projects/${PROJECT}/models/balance${provider ? `?provider=${provider}` : ""}${
      force ? `${provider ? "&" : "?"}force=1` : ""
    }`;

  it("TokenDance: reads balance.balance in micro-yuan as CNY yuan, asking with the group's stored key", async () => {
    const { app } = assembleBalance({ groupKey: () => "sk-td-secret-0001" });
    const calls = stubVendors(() => json(200, TOKENDANCE_REPLY));
    const res = await app.request(balancePath("tokendance"));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain("sk-td-secret-0001");
    const body = JSON.parse(text) as ModelBalanceResponse;
    expect(body).toMatchObject({
      ok: true,
      provider: "tokendance",
      amount: "0.162811",
      currency: "CNY",
    });
    expect(Date.parse(body.fetchedAt)).not.toBeNaN();
    expect(calls).toEqual([{ url: TOKENDANCE_URL, authorization: "Bearer sk-td-secret-0001" }]);
  });

  it("DeepSeek: the first currency is the headline, the others ride along, is_available passes through", async () => {
    const { app } = assembleBalance({ groupKey: () => "sk-ds-secret-0002" });
    const calls = stubVendors(() => json(200, DEEPSEEK_REPLY));
    const res = await app.request(balancePath("deepseek"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as ModelBalanceResponse;
    expect(body).toMatchObject({
      ok: true,
      provider: "deepseek",
      amount: "110.00",
      currency: "CNY",
      available: true,
      others: [{ amount: "5.00", currency: "USD" }],
    });
    expect(calls).toEqual([{ url: DEEPSEEK_URL, authorization: "Bearer sk-ds-secret-0002" }]);
  });

  it("a group with no stored key answers no_key, and nobody is called", async () => {
    const { app, config } = assembleBalance({ groupKey: () => undefined });
    const calls = stubVendors(() => json(200, TOKENDANCE_REPLY));
    const res = await app.request(balancePath("tokendance"));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: false, provider: "tokendance", error: "no_key" });
    expect(calls).toEqual([]);
    expect(config.calls).toEqual([
      { method: "getGroupBalanceConnection", args: [PROJECT, "tokendance"] },
    ]);
  });

  it("Penguin Go: reads the group account where the group is, a configured origin or the production one, and leaks no account state", async () => {
    const configured = assembleBalance({
      penguinGoOrigin: "http://localhost:8787",
      groupKey: () => KEY,
      baseUrl: "http://localhost:8787/api/v1",
    });
    const fake = stubFetch(() => jsonResponse(REPLY));
    const res = await configured.app.request(balancePath("penguin-go"));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(JSON.parse(text)).toMatchObject({
      ok: true,
      provider: "penguin-go",
      amount: "110.00",
      currency: "CNY",
    });
    for (const secret of [KEY, "private-go-account", "private-key-alias"])
      expect(text).not.toContain(secret);
    expect(fake.calls.map((c) => [c.method, c.url, c.headers.get("authorization")])).toEqual([
      ["GET", "http://localhost:8787/api/me/by-key", `Bearer ${KEY}`],
    ]);

    // On the production address that one answers, and a replacement group key
    // is asked with rather than served the old account's reading.
    const production = assembleBalance({ groupKey: () => KEY });
    const second = stubFetch(() => jsonResponse(REPLY));
    await production.app.request(balancePath("penguin-go"));
    expect(second.calls.map((c) => c.url)).toEqual(["https://go.penguin.ooo/api/me/by-key"]);
    const replacement = assembleBalance({ groupKey: () => "ep_replacement_account" });
    const third = stubFetch(() => jsonResponse(REPLY));
    await replacement.app.request(balancePath("penguin-go"));
    expect(third.calls.map((c) => c.headers.get("authorization"))).toEqual([
      "Bearer ep_replacement_account",
    ]);
  });

  it("a group without a balance endpoint answers unsupported; a missing provider is a bad request", async () => {
    const { app, config } = assembleBalance({ groupKey: () => "sk-td-secret-0001" });
    const calls = stubVendors(() => json(200, TOKENDANCE_REPLY));
    for (const provider of ["openrouter", "custom", "no-such-group"]) {
      const res = await app.request(balancePath(provider));
      expect(res.status, provider).toBe(200);
      expect(await res.json(), provider).toMatchObject({ ok: false, error: "unsupported" });
    }
    expect((await app.request(balancePath())).status).toBe(400);
    expect(calls).toEqual([]);
    // Neither the unsupported groups nor the bad request reached the store.
    expect(config.calls).toEqual([]);
  });

  it("a vendor failure is an answer, carrying the status and none of the vendor's text", async () => {
    const { app } = assembleBalance({ groupKey: () => "sk-td-secret-0001" });
    stubVendors((url) =>
      url === DEEPSEEK_URL
        ? json(401, {
            error: { message: "Authentication Fails, Your api key: ****0002 is invalid" },
          })
        : json(200, { balance: { credits: 58000000 } }),
    );
    const refused = await app.request(balancePath("deepseek"));
    expect(refused.status).toBe(200);
    const refusedText = await refused.text();
    expect(refusedText).not.toContain("Authentication Fails");
    expect(refusedText).not.toContain("0002");
    expect(refusedText).not.toContain("sk-td-secret-0001");
    expect(JSON.parse(refusedText)).toMatchObject({
      ok: false,
      error: "upstream_failed",
      status: 401,
    });
    // A reply without the documented figure is a failure, never a zero.
    expect(await (await app.request(balancePath("tokendance"))).json()).toMatchObject({
      ok: false,
      error: "upstream_failed",
    });

    vi.unstubAllGlobals();
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("fetch failed");
    });
    expect(await (await app.request(balancePath("deepseek", true))).json()).toMatchObject({
      ok: false,
      error: "upstream_failed",
    });
  });

  it("the access gate runs before the vendor is asked", async () => {
    const access = new RecordingAccess((kind) =>
      kind === "access" ? new HttpError(404, "no_project", "No such Project.") : null,
    );
    const { app, config } = assembleBalance({ access, groupKey: () => "sk-td-secret-0001" });
    const calls = stubVendors(() => json(200, TOKENDANCE_REPLY));
    const res = await app.request(balancePath("tokendance"));
    expect(res.status).toBe(404);
    expect(access.checks).toEqual([`access:u-test:${PROJECT}`]);
    expect(calls).toEqual([]);
    expect(config.calls).toEqual([]);
  });
});
