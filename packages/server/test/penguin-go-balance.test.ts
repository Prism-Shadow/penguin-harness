/**
 * Penguin Go account balances through the complete platform's HTTP routes.
 *
 * - Given a runtime without the optional Go and ModelScope configuration, the full platform
 *   boots without querying a balance, and a later request uses the production Go origin.
 * - Given an explicit Go origin and a group on it, as authorization leaves one, the balance is asked
 *   there; only the group key is sent and only the balance reading comes back.
 * - Given a group on Penguin Go's published address, it is asked there, whatever that origin is.
 * - Given a model group that points at an address of its own, its key goes to neither origin.
 * - Given no group key, nothing is borrowed: not PENGUIN_GO_API_KEY, which Penguin Go no longer
 *   reads, and never a model's own key or a vendor key.
 * - Given a member or stranger, only the member may read the balance.
 *
 * The reading's cache and its ledger conversion (the exact CNY digits, the per-origin cache
 * entries, the typed failures) are the model domain package's suite.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MODEL_CATALOG } from "../src/model-catalog/index.js";
import { jsonResponse, stubFetch } from "./fixtures/fetch.js";
import type { FetchFake } from "./fixtures/fetch.js";
import { apiClient, createTestApp, provisionUser } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const KEY = "ep_go_group_secret";
const REPLY = {
  user: { username: "private-go-account" },
  balance: { units: "110000000000000", currency: "CNY", displayCurrency: "USD", amount: 15.71 },
  key: { alias: "private-key-alias" },
};

describe.each([
  {
    name: "an older runtime's configuration",
    origin: undefined,
    url: "https://go.penguin.ooo/api/me/by-key",
  },
  {
    name: "the explicitly configured secondary domain",
    origin: "https://token.penguin.ooo",
    url: "https://token.penguin.ooo/api/me/by-key",
  },
  {
    name: "an explicit Go origin",
    origin: "http://localhost:8787",
    url: "http://localhost:8787/api/me/by-key",
  },
])("Penguin Go balances with $name", ({ origin, url }) => {
  let t: TestApp;
  let owner: ReturnType<typeof apiClient>;
  let projectId: string;
  let fake: FetchFake;
  let sequence = 0;
  const model = MODEL_CATALOG.find((m) => m.provider === "penguin-go" && !m.retired)!;
  const read = (force = false) =>
    owner.get(
      `/api/projects/${projectId}/models/balance?provider=penguin-go${force ? "&force=1" : ""}`,
    );
  const setKey = (apiKey: string) =>
    owner.put(`/api/projects/${projectId}/models/providers/penguin-go`, { apiKey });
  const moveTo = (baseUrl: string) =>
    owner.put(`/api/projects/${projectId}/models/providers/penguin-go`, { baseUrl });

  beforeAll(async () => {
    fake = stubFetch(() => {
      throw new Error("boot must not query an account");
    });
    t = await createTestApp({
      config: { penguinGoOrigin: origin, modelscopeBridgeUrl: undefined },
    });
    expect(fake.calls).toEqual([]);
    const { cookie } = await provisionUser(t.app, "go_owner");
    owner = apiClient(t.app, cookie);
    vi.unstubAllGlobals();
  });
  afterAll(async () => {
    await t.cleanup();
  });
  beforeEach(async () => {
    projectId = `go_owner-balance_${++sequence}`;
    expect((await owner.post("/api/projects", { projectId, name: "Go balance" })).status).toBe(201);
    expect(
      (
        await owner.put(`/api/projects/${projectId}/models`, {
          defaultModel: { provider: "penguin-go", modelId: model.modelId },
          models: [{ provider: "penguin-go", modelId: model.modelId }],
        })
      ).status,
    ).toBe(200);
    fake = stubFetch(() => jsonResponse(REPLY));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("boots the full platform and reads the group account at the authorization origin", async () => {
    expect((await owner.get("/api/version")).status).toBe(200);
    expect((await setKey(KEY)).status).toBe(200);
    if (origin !== undefined) await moveTo(`${origin}/api/v1`);
    expect(fake.calls).toEqual([]);
    const response = await read();
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(JSON.parse(text)).toMatchObject({
      ok: true,
      provider: "penguin-go",
      amount: "110.00",
      currency: "CNY",
    });
    for (const secret of [KEY, "private-go-account", "private-key-alias"])
      expect(text).not.toContain(secret);
    expect(fake.calls.map((c) => [c.method, c.url, c.headers.get("authorization")])).toEqual([
      ["GET", url, `Bearer ${KEY}`],
    ]);
  });

  it("asks at the published address while the group is there, not at the authorization origin", async () => {
    await setKey(KEY);
    expect(await (await read(true)).json()).toMatchObject({ ok: true, amount: "110.00" });
    expect(fake.calls.map((c) => c.url)).toEqual(["https://go.penguin.ooo/api/me/by-key"]);
  });

  it("asks nobody while the group points at an address of its own", async () => {
    await setKey(KEY);
    await moveTo("https://custom-model.example/api/v1");
    expect(await (await read(true)).json()).toMatchObject({ ok: false, error: "custom_base_url" });
    expect(fake.calls).toEqual([]);
  });

  it("borrows no environment key, the retired Go variable included: only the stored group key is sent", async () => {
    vi.stubEnv("PENGUIN_GO_API_KEY", "ep_go_env_secret");
    vi.stubEnv("OPENAI_API_KEY", "vendor-secret");
    expect(await (await read()).json()).toMatchObject({ ok: false, error: "no_key" });
    expect(fake.calls).toEqual([]);
    await setKey(KEY);
    expect(await (await read()).json()).toMatchObject({ ok: true, amount: "110.00" });
    expect(fake.calls.map((c) => c.headers.get("authorization"))).toEqual([`Bearer ${KEY}`]);
  });

  it("does not query with a model's own key or another provider's environment key", async () => {
    vi.stubEnv("OPENAI_API_KEY", "vendor-secret");
    vi.stubEnv("DEEPSEEK_API_KEY", "other-vendor-secret");
    await owner.put(`/api/projects/${projectId}/models`, {
      models: [{ provider: "penguin-go", modelId: model.modelId, apiKey: "ep_model_only" }],
    });
    expect(await (await read()).json()).toMatchObject({ ok: false, error: "no_key" });
    expect(fake.calls).toEqual([]);
  });

  it("lets a project member read the account while a stranger is refused", async () => {
    await setKey(KEY);
    const member = await provisionUser(t.app, "go_member");
    await owner.post(`/api/projects/${projectId}/members`, { userId: "go_member" });
    const memberClient = apiClient(t.app, member.cookie);
    const endpoint = `/api/projects/${projectId}/models/balance?provider=penguin-go`;
    expect(await (await memberClient.get(endpoint)).json()).toMatchObject({
      ok: true,
      amount: "110.00",
    });
    const stranger = await provisionUser(t.app, "go_stranger");
    expect((await apiClient(t.app, stranger.cookie).get(endpoint)).status).toBe(404);
  });
});
