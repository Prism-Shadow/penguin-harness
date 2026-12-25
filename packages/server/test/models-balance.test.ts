/**
 * Group balances (GET /api/projects/:p/models/balance), through the full server: which key the
 * balance read may borrow from the environment, and who may read it.
 *
 * - Without a group key, DeepSeek uses DEEPSEEK_API_KEY while its group names no base URL or
 *   DeepSeek's own default endpoint; pointed at any other base URL, it uses nothing.
 * - A group's key, stored or borrowed, goes only where the group's requests go. Given a base URL
 *   that is not the vendor's, on the group or in the vendor's `*_BASE_URL` variable, no request
 *   leaves at all, a cached reading is not served, and the answer names the reason; back at the
 *   vendor's address, the vendor is asked again.
 * - A gateway is never lent a variable, even with its base URL cleared.
 * - A model's own key is never asked with, so a group whose only key sits on one model answers
 *   no_key; the reading itself is cached for the same key until a forced refresh or a new key;
 *   any member may read a Project's balances, a stranger may not.
 *
 * The vendors are stood in for at the wire: `fetch` is stubbed globally, which is the call the
 * reader really makes (the server routes it through the proxy dispatcher in production), so
 * the URL, the Bearer header and each vendor's documented reply shape are all exercised. The
 * reader and its per-vendor reply parsing are the model domain package's suite.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MODEL_CATALOG } from "../src/model-catalog/index.js";
import type { ModelBalanceResponse, ProjectCreateResponse } from "../src/api/types.js";
import { apiClient, createTestApp, provisionUser } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const TOKENDANCE_URL = "https://tokendance.space/portal/api/v1/user/balance";
const DEEPSEEK_URL = "https://api.deepseek.com/user/balance";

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

/** Records every address the app sends a request to, and with which key, whatever the address is. */
function recordEveryRequest(): VendorCall[] {
  const calls: VendorCall[] = [];
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    calls.push({ url, authorization: new Headers(init?.headers).get("authorization") });
    return json(200, url === DEEPSEEK_URL ? DEEPSEEK_REPLY : TOKENDANCE_REPLY);
  });
  return calls;
}

describe("GET /api/projects/:p/models/balance", () => {
  let t: TestApp;
  let owner: ReturnType<typeof apiClient>;
  let projectId: string;
  const tokenDanceRow = MODEL_CATALOG.find((m) => m.provider === "tokendance" && !m.retired)!;
  const balance = (provider: string, force = false) =>
    owner.get(
      `/api/projects/${projectId}/models/balance?provider=${provider}${force ? "&force=1" : ""}`,
    );
  /**
   * Narrows the table to one preset of each balance group and stores the given keys as the
   * groups' keys, the way Enter key and Connect do (an omitted key keeps the stored one).
   */
  const storeKeys = async (keys: { tokendance?: string; deepseek?: string }) => {
    const res = await owner.put(`/api/projects/${projectId}/models`, {
      defaultModel: { provider: "deepseek", modelId: "deepseek-v4-pro" },
      models: [
        { provider: "tokendance", modelId: tokenDanceRow.modelId },
        { provider: "deepseek", modelId: "deepseek-v4-pro" },
      ],
    });
    expect(res.status).toBe(200);
    for (const [provider, apiKey] of Object.entries(keys)) {
      const group = await owner.put(`/api/projects/${projectId}/models/providers/${provider}`, {
        apiKey,
      });
      expect(group.status).toBe(200);
    }
  };

  beforeEach(async () => {
    t = await createTestApp();
    const { cookie } = await provisionUser(t.app, "alice");
    owner = apiClient(t.app, cookie);
    const created = (await (
      await owner.post("/api/projects", { projectId: "alice-balance", name: "Balances" })
    ).json()) as ProjectCreateResponse;
    projectId = created.project.projectId;
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await t.cleanup();
  });

  it("DeepSeek with no stored key asks with DEEPSEEK_API_KEY, the key a Session on its rows would use", async () => {
    vi.stubEnv("DEEPSEEK_API_KEY", "sk-ds-env-0003");
    await storeKeys({});
    const calls = stubVendors(() => json(200, DEEPSEEK_REPLY));
    const res = await balance("deepseek");
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain("sk-ds-env-0003");
    expect(JSON.parse(text)).toMatchObject({ ok: true, provider: "deepseek", amount: "110.00" });
    expect(calls).toEqual([{ url: DEEPSEEK_URL, authorization: "Bearer sk-ds-env-0003" }]);
  });

  it("a model's own key is never asked with: a group whose only key sits on one model answers no_key", async () => {
    vi.stubEnv("DEEPSEEK_API_KEY", "");
    const res = await owner.put(`/api/projects/${projectId}/models`, {
      models: [
        { provider: "tokendance", modelId: tokenDanceRow.modelId, apiKey: "sk-td-row-0005" },
        { provider: "deepseek", modelId: "deepseek-v4-pro", apiKey: "sk-ds-row-0006" },
      ],
    });
    expect(res.status).toBe(200);
    const calls = stubVendors(() => json(200, TOKENDANCE_REPLY));
    for (const provider of ["tokendance", "deepseek"]) {
      expect(await (await balance(provider)).json(), provider).toMatchObject({
        ok: false,
        error: "no_key",
      });
    }
    expect(calls).toEqual([]);
  });

  it("DeepSeek pointed at another base URL as a group uses no DEEPSEEK_API_KEY; at its own default endpoint, or with none, it does", async () => {
    vi.stubEnv("DEEPSEEK_API_KEY", "sk-ds-env-0003");
    await storeKeys({});
    const group = `/api/projects/${projectId}/models/providers/deepseek`;
    const calls = stubVendors(() => json(200, DEEPSEEK_REPLY));
    await owner.put(group, { baseUrl: "https://proxy.example/deepseek" });
    expect(await (await balance("deepseek")).json()).toMatchObject({
      ok: false,
      error: "no_key",
    });
    expect(calls).toEqual([]);

    for (const baseUrl of ["https://api.deepseek.com/", null]) {
      calls.length = 0;
      await owner.put(group, { baseUrl });
      expect(await (await balance("deepseek", true)).json(), String(baseUrl)).toMatchObject({
        ok: true,
        amount: "110.00",
      });
      expect(calls).toEqual([{ url: DEEPSEEK_URL, authorization: "Bearer sk-ds-env-0003" }]);
    }
  });

  it.each([
    ["deepseek", DEEPSEEK_URL, ["https://api.deepseek.com/anthropic", null]],
    ["tokendance", TOKENDANCE_URL, ["https://TokenDance.space/gateway/v1/"]],
  ] as const)(
    "%s pointed at a gateway of one's own sends its key nowhere, a cached reading included",
    async (provider, vendorUrl, ownAddresses) => {
      vi.stubEnv("DEEPSEEK_BASE_URL", "");
      await storeKeys({ [provider]: "sk-stored-0009" });
      const group = `/api/projects/${projectId}/models/providers/${provider}`;
      const calls = recordEveryRequest();
      expect(await (await balance(provider)).json()).toMatchObject({ ok: true });
      expect(calls).toEqual([{ url: vendorUrl, authorization: "Bearer sk-stored-0009" }]);

      calls.length = 0;
      await owner.put(group, { baseUrl: "https://llm.corp.example/v1" });
      for (const force of [false, true]) {
        const text = await (await balance(provider, force)).text();
        expect(JSON.parse(text)).toMatchObject({ ok: false, provider, error: "custom_base_url" });
        expect(text).not.toContain("sk-stored-0009");
      }
      expect(calls).toEqual([]);

      for (const baseUrl of ownAddresses) {
        calls.length = 0;
        await owner.put(group, { baseUrl });
        expect(await (await balance(provider, true)).json(), String(baseUrl)).toMatchObject({
          ok: true,
        });
        expect(calls).toEqual([{ url: vendorUrl, authorization: "Bearer sk-stored-0009" }]);
      }
    },
  );

  it("DEEPSEEK_BASE_URL names a gateway: a group with no base URL goes there, so neither its key nor the variable's reaches DeepSeek", async () => {
    vi.stubEnv("DEEPSEEK_BASE_URL", "https://llm.corp.example/deepseek");
    vi.stubEnv("DEEPSEEK_API_KEY", "sk-gateway-env-0010");
    await storeKeys({});
    const calls = recordEveryRequest();
    expect(await (await balance("deepseek")).json()).toMatchObject({ error: "custom_base_url" });
    await storeKeys({ deepseek: "sk-gateway-0011" });
    expect(await (await balance("deepseek")).json()).toMatchObject({ error: "custom_base_url" });
    expect(calls).toEqual([]);

    // The group's own base URL outranks the variable, for a request and so for the balance.
    await owner.put(`/api/projects/${projectId}/models/providers/deepseek`, {
      baseUrl: "https://api.deepseek.com",
    });
    expect(await (await balance("deepseek")).json()).toMatchObject({ ok: true });
    expect(calls).toEqual([{ url: DEEPSEEK_URL, authorization: "Bearer sk-gateway-0011" }]);
  });

  it("a DeepSeek group switched to another vendor's protocol, with no base URL, goes to that vendor: DeepSeek is not asked", async () => {
    vi.stubEnv("OPENAI_BASE_URL", "");
    vi.stubEnv("OPENAI_API_KEY", "sk-openai-env-0004");
    vi.stubEnv("DEEPSEEK_API_KEY", "sk-ds-env-0003");
    await storeKeys({});
    await owner.put(`/api/projects/${projectId}/models/providers/deepseek`, {
      clientType: "openai-chat",
    });
    const calls = recordEveryRequest();
    expect(await (await balance("deepseek")).json()).toMatchObject({ error: "custom_base_url" });
    expect(calls).toEqual([]);
  });

  it("TokenDance is a gateway: the environment lends its rows nothing, so no stored key is no_key", async () => {
    vi.stubEnv("OPENAI_API_KEY", "sk-openai-env-0004");
    vi.stubEnv("DEEPSEEK_API_KEY", "sk-ds-env-0003");
    await storeKeys({});
    const calls = stubVendors(() => json(200, TOKENDANCE_REPLY));
    expect(await (await balance("tokendance")).json()).toMatchObject({
      ok: false,
      provider: "tokendance",
      error: "no_key",
    });
    expect(calls).toEqual([]);
  });

  it("a gateway with its base URL cleared is still lent nothing: only a first-party vendor group borrows its variable", async () => {
    // TokenDance's rows would then go to OPENAI_* on api.openai.com; that key must never reach
    // TokenDance's balance endpoint.
    vi.stubEnv("OPENAI_API_KEY", "sk-openai-env-0004");
    await storeKeys({});
    await owner.put(`/api/projects/${projectId}/models/providers/tokendance`, { baseUrl: null });
    const calls = stubVendors(() => json(200, TOKENDANCE_REPLY));
    expect(await (await balance("tokendance")).json()).toMatchObject({
      ok: false,
      provider: "tokendance",
      error: "no_key",
    });
    expect(calls).toEqual([]);
  });

  it("answers from the cache for the same key, asks again on force or for a new key", async () => {
    await storeKeys({ tokendance: "sk-td-secret-0001" });
    const calls = stubVendors(() => json(200, TOKENDANCE_REPLY));
    const first = (await (await balance("tokendance")).json()) as ModelBalanceResponse;
    const second = (await (await balance("tokendance")).json()) as ModelBalanceResponse;
    expect(calls).toHaveLength(1);
    // The cached answer keeps the time it was read at.
    expect(second).toEqual(first);

    await balance("tokendance", true);
    expect(calls).toHaveLength(2);

    // A new authorization writes a new key: the old account's balance must not be served.
    await storeKeys({ tokendance: "sk-td-secret-0003" });
    await balance("tokendance");
    expect(calls).toHaveLength(3);
    expect(calls[2]!.authorization).toBe("Bearer sk-td-secret-0003");
  });

  it("any member may read a Project's balances; a stranger may not", async () => {
    await storeKeys({ tokendance: "sk-td-secret-0001" });
    stubVendors(() => json(200, TOKENDANCE_REPLY));
    const bob = await provisionUser(t.app, "bob");
    expect((await owner.post(`/api/projects/${projectId}/members`, { userId: "bob" })).status).toBe(
      201,
    );
    const asBob = apiClient(t.app, bob.cookie);
    const read = await asBob.get(`/api/projects/${projectId}/models/balance?provider=tokendance`);
    expect(read.status).toBe(200);
    expect(await read.json()).toMatchObject({ ok: true, amount: "0.162811" });
    const carol = await provisionUser(t.app, "carol");
    const asCarol = apiClient(t.app, carol.cookie);
    const refused = await asCarol.get(
      `/api/projects/${projectId}/models/balance?provider=tokendance`,
    );
    expect(refused.status).toBe(404);
  });
});
