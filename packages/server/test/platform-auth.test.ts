/**
 * Penguin Go key delivery, through the routes: the platform's device authorization, as the
 * models page drives it through /api/projects/:p/platform-auth, and the catalog sync that
 * follows.
 *
 * - Given a Project whose Penguin Go group has no key, the owner's authorization writes the
 *   delivered key once, as the group's key every model of the group uses, and adds the
 *   delivered models the group lacks with their list price, routing and promotion (a member is
 *   refused, and a sync before any key asks for reauthorization); a model the group already
 *   holds receives the platform's price and promotion; nothing of the account or the key itself
 *   is answered back. In a group where no model uses the key yet (every one keyed on its own, and
 *   nothing new delivered), the key still lands and the flow completes with a count of 0.
 * - The group's first key offers its DeepSeek V4.1 Flash as the default
 *   (connect-default-offer.test.ts has the rule) on the completed flow, and leaves the default as
 *   it was; a delivery that brings back the row the user deleted offers nothing.
 * - Given an existing model, a later sync refreshes its list price and promotion, including a
 *   promotion-only change or an ended promotion, and reports that update. An unchanged sync
 *   is a no-op.
 * - Given user annotations and models absent from the platform response, sync preserves them
 *   and other groups while updating the advertised model's prices and promotion.
 * - Given a preset with a platform promotion, adding presets preserves it, Restore defaults
 *   clears it, and a subsequent group sync restores it on the platform's own list price.
 * - When Penguin Go adds Gemini presets, authorization and sync use the stricter of the
 *   catalog and platform output limits, even when the platform omits its limit.
 * - A later sync also adds newly listed models with their price, routing and promotion.
 * - The price a sync writes is the platform's whole table: modality tables and the per-call price
 *   beside the text prices, on a new row and on a listed one alike, replacing the row's table —
 *   a modality table the platform no longer states goes — and a promotion takes its fraction off
 *   every price. Until the platform ships modality prices (a temporary guard), a platform model
 *   stating only text prices keeps the row's own modality tables and per-call price.
 * - Given the platform's DeepSeek row with its peak/off-peak schedule, a sync stores the schedule
 *   beside the platform's list price and promotion, and usage on it is priced on that schedule —
 *   at the figure Penguin Go charged for the same request — although the platform's price is not
 *   the catalog's to the digit. A save that changes the row's price drops the schedule with the
 *   promotion, Restore defaults drops it, and the next sync brings it back.
 * - A sync names the group's built-in presets the table lacks and the platform's catalog does not
 *   list (Nano Banana 2.1), which only "Add new models" can add.
 * - An added model stores its protocol and endpoint per field against the group's table as
 *   the file holds it (never the catalog's): a field the table holds is followed — a group
 *   pointed at a proxy takes the new model along, with its key — and one the table lacks is
 *   written on the model in full.
 * - Disconnect (clearing the group key) leaves every model in place, none using the key, and a
 *   sync asks for authorization again.
 * - The platform's start backoff reaches the caller as a 429 with Retry-After.
 *
 * No test reaches the network: the platform is the suite's fetch fake, standing in for the
 * global fetch. The delivery's validation and the flow's single-delivery local retry (a
 * rejected stored key, a failed write, a rate-limited poll, a cancel in flight) are the model
 * domain package's suite.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ModelsResponse,
  PlatformAuthFlowStatusResponse,
  PlatformAuthStartResponse,
  PlatformModelSyncResponse,
  ProjectCreateResponse,
} from "../src/api/types.js";
import { jsonResponse, stubFetch } from "./fixtures/fetch.js";
import { ratesAt, requestCostUsd } from "../src/services/usage-service.js";
import { apiClient, createTestApp, provisionUser } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const json = (status: number, body: unknown): Response => jsonResponse(body, status);

/** Penguin Go's DeepSeek V4.1 Flash, which the group's first key offers as the default. */
const PENGUIN_GO_FLASH = { provider: "penguin-go", modelId: "deepseek-flash" };
/** A new Project's default model. */
const DEEPSEEK_FLASH = { provider: "deepseek", modelId: "deepseek-flash" };

const deliveryBody = {
  status: "claimed",
  client: { id: "penguin-harness", displayName: "PenguinHarness" },
  user: { id: 7, username: "penguin-go-user", displayName: "Penguin Go User", avatarUrl: null },
  apiKey: "ignored-top-level-key",
  connection: {
    apiKey: "sk-penguin-go-secret-0001",
    endpoints: {
      mmsp: "https://go.penguin.ooo/api/v1",
      openai: "https://token.penguin.ooo/api",
      google: "https://token.penguin.ooo/api",
      anthropic: "https://token.penguin.ooo/api/anthropic",
    },
    models: [
      {
        provider: "google",
        modelId: "gemini-3.8-flash",
        displayName: "Gemini 3.8 Flash",
        contextWindow: 1_048_576,
        maxOutputTokens: 65_536,
        supportsVision: true,
        pricing: {
          unit: "usd_per_mtok",
          cacheRead: 0,
          cacheWrite: 0.625,
          output: 5,
        },
        listPricing: {
          unit: "usd_per_mtok",
          cacheRead: 0,
          cacheWrite: 1.25,
          output: 10,
        },
        discount: 0.5,
        recommendedRoute: {
          protocol: "google-generative-language",
          endpoint: "google",
        },
      },
      {
        provider: "deepseek",
        modelId: "deepseek-future",
        displayName: "DeepSeek Future",
        contextWindow: 1_000_000,
        maxOutputTokens: 65_536,
        supportsVision: false,
        pricing: {
          unit: "usd_per_mtok",
          cacheRead: 0.03,
          cacheWrite: 0.15,
          output: 0.6,
        },
        recommendedRoute: {
          protocol: "deepseek-responses",
          endpoint: "openai",
        },
      },
    ],
  },
};

const syncCatalog = (models: unknown[] = deliveryBody.connection.models) => ({
  schemaVersion: 1,
  catalogVersion: "a".repeat(64),
  endpoints: deliveryBody.connection.endpoints,
  models,
});

describe("Penguin Go key authorization routes", () => {
  let t: TestApp;
  let owner: ReturnType<typeof apiClient>;
  let member: ReturnType<typeof apiClient>;
  let projectId: string;
  let pollCount: number;
  let currentCatalogModels: unknown[];
  /** The models the delivery lists (the connection's own, unless a scenario says otherwise). */
  let deliveredModels: unknown[];

  beforeEach(async () => {
    t = await createTestApp();
    const ownerUser = await provisionUser(t.app, "penguin_api_owner");
    owner = apiClient(t.app, ownerUser.cookie);
    const memberUser = await provisionUser(t.app, "penguin_api_member");
    member = apiClient(t.app, memberUser.cookie);
    projectId = (
      (await (
        await owner.post("/api/projects", {
          projectId: "penguin_api_owner-project",
          name: "Penguin Go Project",
        })
      ).json()) as ProjectCreateResponse
    ).project.projectId;
    // The default its owner chose (a new Project starts with none).
    expect(
      (await owner.put(`/api/projects/${projectId}/models/default`, DEEPSEEK_FLASH)).status,
    ).toBe(200);
    expect(
      (await owner.post(`/api/projects/${projectId}/members`, { userId: "penguin_api_member" }))
        .status,
    ).toBe(201);

    pollCount = 0;
    currentCatalogModels = [...deliveryBody.connection.models];
    deliveredModels = [...deliveryBody.connection.models];
    stubFetch((call) => {
      const { pathname } = new URL(call.url);
      if (pathname === "/api/auth/desktop/start") {
        const body = JSON.parse(call.body) as Record<string, unknown>;
        expect(body.client).toEqual({ id: "penguin-harness" });
        expect(String(body.code)).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(String(body.deviceSecret)).toMatch(/^[A-Za-z0-9_-]{43}$/);
        return json(201, { expiresAt: new Date(Date.now() + 10 * 60_000).toISOString() });
      }
      if (pathname === "/api/auth/desktop/poll") {
        pollCount += 1;
        return pollCount === 1
          ? json(200, { status: "pending", expiresInSeconds: 500 })
          : json(200, {
              ...deliveryBody,
              connection: { ...deliveryBody.connection, models: deliveredModels },
            });
      }
      if (pathname === "/api/client/models") {
        expect(call.headers.get("authorization")).toBe("Bearer sk-penguin-go-secret-0001");
        return json(200, syncCatalog(currentCatalogModels));
      }
      throw new Error(`Unexpected platform request: ${pathname}`);
    });
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await t.cleanup();
  });

  const base = () => `/api/projects/${projectId}/platform-auth`;
  const models = async (): Promise<ModelsResponse> =>
    (await (await owner.get(`/api/projects/${projectId}/models`)).json()) as ModelsResponse;
  /** The owner's authorization, polled to its end: pending once, then the delivery. */
  const authorize = async (): Promise<PlatformAuthFlowStatusResponse> => {
    const started = (await (
      await owner.post(`${base()}/start`, {})
    ).json()) as PlatformAuthStartResponse;
    await owner.get(`${base()}/${started.flowId}/status`);
    return (await (
      await owner.get(`${base()}/${started.flowId}/status`)
    ).json()) as PlatformAuthFlowStatusResponse;
  };
  const sync = async (): Promise<PlatformModelSyncResponse> =>
    (await (await owner.post(`${base()}/sync`, {})).json()) as PlatformModelSyncResponse;
  const promotionOf = (modelId: string) =>
    t.deps.db
      .prepare(
        "SELECT discount FROM model_promotions WHERE project_id = ? AND provider = ? AND model_id = ?",
      )
      .get(projectId, "penguin-go", modelId);

  it("writes the delivered key once, as the group's key, adds the models the group lacks, and exposes no account state", async () => {
    const initial = await models();
    const initialPenguinGoModels = initial.models.filter(
      (model) => model.provider === "penguin-go",
    );
    // The preset group is there before any authorization, keyless, on the platform's endpoint.
    // The delivery lands on top of it: the group ends up with the preset's models and the
    // delivered ones, whichever the preset already carried.
    const deliveredCount = new Set([
      ...initialPenguinGoModels.map((model) => model.modelId),
      ...deliveryBody.connection.models.map((model) => model.modelId),
    ]).size;
    expect(
      initialPenguinGoModels.every(
        (model) => model.effective.baseUrl === "https://go.penguin.ooo/api/v1",
      ),
    ).toBe(true);
    expect(initial.providers["penguin-go"]).toEqual({
      baseUrl: "https://go.penguin.ooo/api/v1",
      clientType: "mmsp",
    });
    expect((await member.post(`${base()}/start`, {})).status).toBe(403);
    const unauthorizedSync = await owner.post(`${base()}/sync`, {});
    expect(unauthorizedSync.status).toBe(409);
    expect(await unauthorizedSync.json()).toMatchObject({
      error: { code: "platform_reauthorization_required" },
    });

    const startResponse = await owner.post(`${base()}/start`, {});
    expect(startResponse.status).toBe(201);
    const started = (await startResponse.json()) as PlatformAuthStartResponse;
    expect(started.authorizeUrl).toMatch(
      /^https:\/\/token\.penguin\.ooo\/desktop\/authorize\?code=/,
    );
    expect(JSON.stringify(started)).not.toContain("deviceSecret");

    const pending = (await (
      await owner.get(`${base()}/${started.flowId}/status`)
    ).json()) as PlatformAuthFlowStatusResponse;
    expect(pending).toEqual({ status: "pending" });

    const done = (await (
      await owner.get(`${base()}/${started.flowId}/status`)
    ).json()) as PlatformAuthFlowStatusResponse;
    // Every model of the group uses the key: the presets and the delivered ones alike. The
    // group's first key offers its DeepSeek V4.1 Flash as the default, and moves nothing.
    expect(done).toEqual({
      status: "completed",
      applied: deliveredCount,
      defaultOffer: { model: PENGUIN_GO_FLASH, current: DEEPSEEK_FLASH },
    });
    expect(JSON.stringify(done)).not.toContain("sk-penguin");

    const after = await models();
    expect(after.defaultModel).toEqual(DEEPSEEK_FLASH);
    const penguinGoModels = after.models.filter((model) => model.provider === "penguin-go");
    expect(penguinGoModels).toHaveLength(deliveredCount);
    expect(after.providers["penguin-go"]?.apiKeyMasked).toBe("sk-p…0001");
    expect(
      penguinGoModels.every(
        (model) =>
          model.effective.apiKeySource === "provider" &&
          model.credential?.apiKeyMasked === undefined,
      ),
    ).toBe(true);
    // A model the built-in catalog does not know arrives with the platform's facts, and with
    // its routing inherited from the group's shared MMSP connection.
    const deepseekFuture = penguinGoModels.find((model) => model.modelId === "deepseek-future");
    expect(deepseekFuture).toMatchObject({
      displayName: "DeepSeek Future",
      contextWindow: 1_000_000,
      vision: false,
      pricing: { cacheRead: 0.03, cacheWrite: 0.15, output: 0.6 },
      effective: {
        baseUrl: "https://go.penguin.ooo/api/v1",
        baseUrlSource: "provider",
        clientType: "mmsp",
        clientTypeSource: "provider",
      },
    });
    expect(deepseekFuture).not.toHaveProperty("credential");
    expect(deepseekFuture).not.toHaveProperty("maxTokens");
    expect(deepseekFuture).not.toHaveProperty("discount");
    // Existing presets receive the platform's list price and promotion too.
    const heldGemini = penguinGoModels.find((model) => model.modelId === "gemini-3.8-flash");
    expect(heldGemini?.pricing).toEqual({
      cacheRead: 0,
      cacheWrite: 1.25,
      output: 10,
    });
    expect(heldGemini?.discount).toBe(0.5);
    expect(promotionOf("gemini-3.8-flash")).toMatchObject({ discount: 0.5 });
    expect(JSON.stringify(after)).not.toContain("sk-penguin-go-secret-0001");
    // Stored once, for the group.
    const raw = await t.deps.projectConfigService.readRaw(projectId);
    expect(JSON.stringify(raw).match(/sk-penguin-go-secret-0001/g)).toHaveLength(1);

    expect((await owner.get(base())).status).toBe(404);
    expect((await owner.post(`${base()}/refresh`, {})).status).toBe(404);
    expect((await owner.post(`${base()}/logout`, {})).status).toBe(404);
  });

  it("in a group where every model has its own key and nothing new is delivered, the key still lands as the group key and the flow completes with 0", async () => {
    const held = (await models()).models.filter((model) => model.provider === "penguin-go");
    expect(held).not.toEqual([]);
    const own = held.map((model, i) => ({
      provider: "penguin-go",
      modelId: model.modelId,
      apiKey: `sk-own-key-000${i}`,
    }));
    expect((await owner.put(`/api/projects/${projectId}/models`, { models: own })).status).toBe(
      200,
    );
    deliveredModels = deliveryBody.connection.models.filter((model) =>
      held.some((h) => h.modelId === model.modelId),
    );

    // The table PUT above dropped the default's row, so the offer names no current default.
    expect(await authorize()).toEqual({
      status: "completed",
      applied: 0,
      defaultOffer: { model: PENGUIN_GO_FLASH },
    });
    const after = await models();
    expect(after.providers["penguin-go"]?.apiKeyMasked).toBe("sk-p…0001");
    expect(
      after.models
        .filter((model) => model.provider === "penguin-go")
        .map((model) => model.effective.apiKeySource),
    ).toEqual(own.map(() => "model"));
  });

  it("a delivery that brings back the DeepSeek V4.1 Flash the user deleted offers no default", async () => {
    const kept = (await models()).models.filter(
      (model) => !(model.provider === "penguin-go" && model.modelId === PENGUIN_GO_FLASH.modelId),
    );
    expect(
      (
        await owner.put(`/api/projects/${projectId}/models`, {
          models: kept.map(({ provider, modelId }) => ({ provider, modelId })),
        })
      ).status,
    ).toBe(200);
    deliveredModels = [
      ...deliveryBody.connection.models,
      { ...deliveryBody.connection.models[1]!, modelId: PENGUIN_GO_FLASH.modelId },
    ];

    const done = await authorize();

    expect(done.status).toBe("completed");
    expect(done.defaultOffer).toBeUndefined();
    const after = await models();
    expect(after.defaultModel).toEqual(DEEPSEEK_FLASH);
    expect(
      after.models.some(
        (model) => model.provider === "penguin-go" && model.modelId === PENGUIN_GO_FLASH.modelId,
      ),
    ).toBe(true);
  });

  it("refreshes an existing model's price and promotion and adds newly listed models", async () => {
    expect((await authorize()).status).toBe("completed");
    // The platform reprices a model the group already holds and adds a promotion.
    currentCatalogModels = currentCatalogModels.map((model) =>
      (model as { modelId?: unknown }).modelId === "deepseek-future"
        ? {
            ...(model as Record<string, unknown>),
            pricing: { unit: "usd_per_mtok", cacheRead: 0.045, cacheWrite: 0.225, output: 0.9 },
            listPricing: { unit: "usd_per_mtok", cacheRead: 0.06, cacheWrite: 0.3, output: 1.2 },
            discount: 0.25,
          }
        : model,
    );
    const repriced = await sync();
    expect(repriced).toMatchObject({ added: 0, updated: 1 });
    expect(repriced.models.find((model) => model.modelId === "deepseek-future")).toMatchObject({
      pricing: { cacheRead: 0.06, cacheWrite: 0.3, output: 1.2 },
      discount: 0.25,
    });
    expect(promotionOf("deepseek-future")).toMatchObject({ discount: 0.25 });
    expect(
      (await t.deps.projectConfigService.getPricing(projectId, "penguin-go", "deepseek-future"))
        ?.peak,
    ).toMatchObject({ cacheRead: 0.045, cacheWrite: 0.225, output: 0.9 });

    currentCatalogModels.push({
      provider: "google",
      modelId: "gemini-future",
      displayName: "Gemini Future",
      contextWindow: 1_048_576,
      maxOutputTokens: 65_536,
      supportsVision: true,
      pricing: {
        unit: "usd_per_mtok",
        cacheRead: 0.05,
        cacheWrite: 0.25,
        output: 1,
      },
      listPricing: {
        unit: "usd_per_mtok",
        cacheRead: 0.1,
        cacheWrite: 0.5,
        output: 2,
      },
      discount: 0.5,
      recommendedRoute: {
        protocol: "google-generative-language",
        endpoint: "google",
      },
    });
    const added = await sync();
    expect(added).toMatchObject({ added: 1, updated: 0 });
    const future = added.models.find((model) => model.modelId === "gemini-future");
    // The output limit the platform reports lands on the row, where every request reads it.
    const futureRow = (
      (await t.deps.projectConfigService.readRaw(projectId)).models as Array<
        Record<string, unknown>
      >
    ).find((m) => m.provider === "penguin-go" && m.model_id === "gemini-future");
    expect(futureRow?.max_output_tokens).toBe(65_536);
    // The file takes the platform's LIST price, and the promotion is stored beside it.
    expect(future).toMatchObject({
      displayName: "Gemini Future",
      contextWindow: 1_048_576,
      vision: true,
      pricing: { cacheRead: 0.1, cacheWrite: 0.5, output: 2 },
      discount: 0.5,
      effective: {
        clientType: "mmsp",
        clientTypeSource: "provider",
        baseUrl: "https://go.penguin.ooo/api/v1",
        baseUrlSource: "provider",
        apiKeySource: "provider",
        apiKeyMasked: "sk-p…0001",
      },
    });
    expect(future).not.toHaveProperty("credential");
    expect(future).not.toHaveProperty("maxTokens");
    expect(future).not.toHaveProperty("listPricing");
    expect(promotionOf("deepseek-future")).toMatchObject({ discount: 0.25 });
    const unchanged = await sync();
    expect(unchanged).toMatchObject({ added: 0, updated: 0 });
    expect(unchanged.updatedAt).toBe(added.updatedAt);
  });

  it("writes the platform's whole price table, modality tables and per-call price included", async () => {
    expect((await authorize()).status).toBe("completed");
    const text = { unit: "usd_per_mtok", cacheRead: 0.03, cacheWrite: 0.15, output: 0.6 };
    currentCatalogModels = [
      {
        ...(deliveryBody.connection.models[1] as Record<string, unknown>),
        // Promoted: the billed table is the list table at half price, price for price.
        pricing: {
          ...text,
          cacheRead: 0.015,
          cacheWrite: 0.075,
          output: 0.3,
          image: { output: 15 },
          tool: { output: 0.005 },
        },
        listPricing: { ...text, image: { output: 30 }, tool: { output: 0.01 } },
        discount: 0.5,
      },
      {
        ...(deliveryBody.connection.models[1] as Record<string, unknown>),
        modelId: "deepseek-search-future",
        displayName: "DeepSeek Search Future",
        pricing: {
          unit: "usd_per_mtok",
          cacheRead: 0,
          cacheWrite: 0,
          output: 0,
          tool: { output: 0.002 },
        },
      },
    ];
    const synced = await sync();
    expect(synced).toMatchObject({ added: 1, updated: 1 });
    expect(synced.models.find((m) => m.modelId === "deepseek-future")).toMatchObject({
      pricing: {
        cacheRead: 0.03,
        cacheWrite: 0.15,
        output: 0.6,
        image: { output: 30 },
        tool: { output: 0.01 },
      },
      discount: 0.5,
    });
    expect(synced.models.find((m) => m.modelId === "deepseek-search-future")?.pricing).toEqual({
      cacheRead: 0,
      cacheWrite: 0,
      output: 0,
      tool: { output: 0.002 },
    });
    // Billed at the promotion, on every price of the table.
    expect(
      (await t.deps.projectConfigService.getPricing(projectId, "penguin-go", "deepseek-future"))
        ?.peak,
    ).toMatchObject({ output: 0.3, image: { output: 15 }, tool: { output: 0.005 } });
    expect((await sync()).updated).toBe(0);

    // The platform drops the image price and the promotion: the row's table is the platform's again.
    currentCatalogModels = [
      {
        ...(deliveryBody.connection.models[1] as Record<string, unknown>),
        pricing: { ...text, tool: { output: 0.01 } },
      },
    ];
    const dropped = await sync();
    expect(dropped).toMatchObject({ added: 0, updated: 1 });
    const row = dropped.models.find((m) => m.modelId === "deepseek-future");
    expect(row?.pricing).toEqual({
      cacheRead: 0.03,
      cacheWrite: 0.15,
      output: 0.6,
      tool: { output: 0.01 },
    });
    expect(row).not.toHaveProperty("discount");
  });

  it("keeps a row's own modality tables while the platform states only text prices for it", async () => {
    expect((await authorize()).status).toBe("completed");
    // The preset Penguin Go search row, priced per call by the catalog.
    const preset = (await models()).models.find(
      (m) => m.provider === "penguin-go" && m.modelId === "deepseek-search",
    );
    expect(preset?.pricing?.tool?.output).toBeGreaterThan(0);
    currentCatalogModels = [
      {
        ...(deliveryBody.connection.models[1] as Record<string, unknown>),
        modelId: "deepseek-search",
        displayName: "DeepSeek Search",
        pricing: { unit: "usd_per_mtok", cacheRead: 0, cacheWrite: 0.1, output: 0 },
      },
    ];
    const synced = await sync();
    expect(synced).toMatchObject({ added: 0, updated: 1 });
    expect(
      synced.models.find((m) => m.provider === "penguin-go" && m.modelId === "deepseek-search")
        ?.pricing,
    ).toEqual({ cacheRead: 0, cacheWrite: 0.1, output: 0, tool: preset!.pricing!.tool });
    expect((await sync()).updated).toBe(0);
  });

  it("refreshes promotion-only changes and clears an ended promotion without rewriting list prices", async () => {
    await authorize();
    const before = await models();
    const remote = deliveryBody.connection.models[0]!;
    currentCatalogModels = [
      {
        ...remote,
        pricing: { unit: "usd_per_mtok", cacheRead: 0, cacheWrite: 0.9375, output: 7.5 },
        discount: 0.25,
      },
    ];
    const changed = await sync();
    expect(changed).toMatchObject({ added: 0, updated: 1, updatedAt: before.updatedAt });
    expect(
      changed.models.find((m) => m.provider === "penguin-go" && m.modelId === remote.modelId),
    ).toMatchObject({ pricing: { cacheRead: 0, cacheWrite: 1.25, output: 10 }, discount: 0.25 });
    expect(
      (await t.deps.projectConfigService.getPricing(projectId, "penguin-go", remote.modelId))?.peak,
    ).toMatchObject({ cacheRead: 0, cacheWrite: 0.9375, output: 7.5 });

    const { discount: _discount, listPricing, ...unpromoted } = remote;
    currentCatalogModels = [{ ...unpromoted, pricing: listPricing }];
    const ended = await sync();
    expect(ended).toMatchObject({ added: 0, updated: 1, updatedAt: before.updatedAt });
    expect(
      ended.models.find((m) => m.provider === "penguin-go" && m.modelId === remote.modelId),
    ).not.toHaveProperty("discount");
    expect(
      (await t.deps.projectConfigService.getPricing(projectId, "penguin-go", remote.modelId))?.peak,
    ).toMatchObject({ cacheRead: 0, cacheWrite: 1.25, output: 10 });
    expect(await sync()).toMatchObject({ added: 0, updated: 0 });
  });

  it("preserves existing annotations, connections, unadvertised models and other groups during sync", async () => {
    deliveredModels = [
      deliveryBody.connection.models[0]!,
      {
        ...deliveryBody.connection.models[1]!,
        pricing: { unit: "usd_per_mtok", cacheRead: 0.015, cacheWrite: 0.075, output: 0.3 },
        listPricing: { unit: "usd_per_mtok", cacheRead: 0.03, cacheWrite: 0.15, output: 0.6 },
        discount: 0.5,
      },
    ];
    await authorize();
    const raw = structuredClone(await t.deps.projectConfigService.readRaw(projectId));
    const rows = raw.models as Array<Record<string, unknown>>;
    const held = rows.find(
      (m) => m.provider === "penguin-go" && m.model_id === "gemini-3.8-flash",
    )!;
    Object.assign(held, {
      display_name: "My Gemini",
      context_window: 8192,
      max_tokens: 1024,
      vision: false,
      fast_mode: true,
      base_url: "https://my-relay.example/api/v1",
      client_type: "mmsp",
      api_key: "sk-model-override",
    });
    await t.deps.projectConfigService.writeRaw(projectId, raw);
    const before = await models();
    // Only one of the two already authorized models is advertised this time.
    currentCatalogModels = [
      {
        ...deliveryBody.connection.models[0]!,
        pricing: { unit: "usd_per_mtok", cacheRead: 0.1, cacheWrite: 1, output: 4 },
        listPricing: { unit: "usd_per_mtok", cacheRead: 0.2, cacheWrite: 2, output: 8 },
      },
    ];
    const result = await sync();
    expect(result).toMatchObject({ added: 0, updated: 1 });
    const after = await t.deps.projectConfigService.readRaw(projectId);
    const expected = structuredClone(raw);
    const expectedRow = (expected.models as Array<Record<string, unknown>>).find(
      (m) => m.provider === "penguin-go" && m.model_id === "gemini-3.8-flash",
    )!;
    expectedRow.pricing = { unit: "usd_per_mtok", cache_read: 0.2, cache_write: 2, output: 8 };
    expect(after).toEqual(expected);
    expect(result.models.filter((m) => m.provider !== "penguin-go")).toEqual(
      before.models.filter((m) => m.provider !== "penguin-go"),
    );
    expect(
      result.models.find((m) => m.provider === "penguin-go" && m.modelId === "deepseek-future"),
    ).toEqual(
      before.models.find((m) => m.provider === "penguin-go" && m.modelId === "deepseek-future"),
    );
  });

  it("keeps newly delivered Gemini presets within both output limits", async () => {
    const flash = deliveryBody.connection.models[0]!;
    const argon = { ...flash, modelId: "gemini-4-argon", displayName: "Gemini 4 Argon" };
    deliveredModels = [flash, { ...argon, maxOutputTokens: undefined }];
    const path = `/api/projects/${projectId}/models`;
    const limits = async () => {
      const raw = await t.deps.projectConfigService.readRaw(projectId);
      return (raw.models as Array<Record<string, unknown>>)
        .filter((m) => m.provider === "penguin-go")
        .map((m) => m.max_output_tokens);
    };
    expect((await owner.put(path, { models: [DEEPSEEK_FLASH] })).status).toBe(200);
    expect((await authorize()).status).toBe("completed");
    expect(await limits()).toEqual([64_000, 64_000]);

    currentCatalogModels = [{ ...argon, maxOutputTokens: 32_000 }];
    expect((await owner.put(path, { models: [DEEPSEEK_FLASH] })).status).toBe(200);
    expect((await sync()).added).toBe(1);
    expect(await limits()).toEqual([32_000]);
  });

  it("seeds audio when Penguin Go adds Argon and preserves a disabled switch on sync", async () => {
    const argon = { provider: "penguin-go", modelId: "gemini-4-argon" };
    const path = `/api/projects/${projectId}/models`;
    const argonRow = (data: ModelsResponse) =>
      data.models.find((m) => m.provider === argon.provider && m.modelId === argon.modelId);
    expect(argonRow(await models())).toMatchObject({ audio: true });

    // The relay's published modalities still omit the audio its Google adapter forwards.
    const advertised = {
      ...deliveryBody.connection.models[0]!,
      modelId: argon.modelId,
      displayName: "Gemini 4 Argon",
      modalities: { input: ["Text", "Image"], output: ["Text"] },
    };
    deliveredModels = [advertised];
    currentCatalogModels = [advertised];
    expect((await owner.put(path, { models: [DEEPSEEK_FLASH] })).status).toBe(200);
    expect((await authorize()).status).toBe("completed");
    expect(argonRow(await models())).toMatchObject({ audio: true });

    expect((await owner.put(path, { models: [{ ...argon, audio: false }] })).status).toBe(200);
    expect((await sync()).added).toBe(0);
    const saved = argonRow(await models());
    expect(saved).toMatchObject(argon);
    expect(saved).not.toHaveProperty("audio");

    // A redirected group might not forward audio, even for the same model ID.
    const relay = "https://custom.invalid/api/v1";
    expect((await owner.put(path, { models: [DEEPSEEK_FLASH] })).status).toBe(200);
    expect((await owner.put(path + "/providers/penguin-go", { baseUrl: relay })).status).toBe(200);
    const redirected = await sync();
    expect(redirected.added).toBe(1);
    expect(argonRow(redirected)).toMatchObject({ effective: { baseUrl: relay } });
    expect(argonRow(redirected)).not.toHaveProperty("audio");
  });

  it("restores a held Argon preset's platform discount after Restore defaults while Add new models preserves it", async () => {
    await authorize();
    const argon = {
      ...deliveryBody.connection.models[0]!,
      modelId: "gemini-4-argon",
      displayName: "Gemini 4 Argon",
      pricing: { unit: "usd_per_mtok", cacheRead: 0.05, cacheWrite: 1, output: 5 },
      listPricing: { unit: "usd_per_mtok", cacheRead: 0.1, cacheWrite: 2, output: 10 },
    };
    currentCatalogModels = [...currentCatalogModels, argon];
    expect(await sync()).toMatchObject({ added: 0, updated: 1 });
    const ref = (m: { provider: string; modelId: string }) =>
      m.provider === "penguin-go" && m.modelId === argon.modelId;
    const add = await owner.post(`/api/projects/${projectId}/models/sync-presets`, { mode: "add" });
    expect(add.status).toBe(200);
    expect((await models()).models.find(ref)?.discount).toBe(0.5);

    const restore = await owner.post(`/api/projects/${projectId}/models/sync-presets`, {
      mode: "restore",
    });
    expect(restore.status).toBe(200);
    expect((await models()).models.find(ref)).not.toHaveProperty("discount");
    const restored = await sync();
    expect(restored).toMatchObject({ added: 1, updated: 2 });
    expect(restored.models.find(ref)).toMatchObject({
      pricing: { cacheRead: 0.1, cacheWrite: 2, output: 10 },
      discount: 0.5,
    });
    expect(
      (await t.deps.projectConfigService.getPricing(projectId, "penguin-go", argon.modelId))?.peak,
    ).toMatchObject({ cacheRead: 0.05, cacheWrite: 1, output: 5 });
    const persisted = await t.deps.projectConfigService.readRaw(projectId);
    const stored = (persisted.models as Array<Record<string, unknown>>).find(
      (m) => m.provider === "penguin-go" && m.model_id === argon.modelId,
    )!;
    expect(stored).toMatchObject({ pricing: { cache_read: 0.1, cache_write: 2, output: 10 } });
    expect(stored).not.toHaveProperty("discount");
    expect(await sync()).toMatchObject({ added: 0, updated: 0 });
  });

  it("prices Penguin Go's DeepSeek row on the schedule the platform sends, at what the platform charged", async () => {
    await authorize();
    /** Penguin Go's DeepSeek V4.1 Flash as its catalog listed it on 2026-12-14. */
    const flash = {
      provider: "deepseek",
      modelId: "deepseek-flash",
      displayName: "DeepSeek V4.1 Flash",
      contextWindow: 1_000_000,
      maxOutputTokens: 393_216,
      supportsVision: true,
      pricing: {
        unit: "usd_per_mtok",
        cacheRead: 0.00342857142857,
        cacheWrite: 0.171428571428,
        output: 0.685714285716,
      },
      listPricing: {
        unit: "usd_per_mtok",
        cacheRead: 0.00571428571429,
        cacheWrite: 0.285714285714,
        output: 1.14285714286,
      },
      discount: 0.4,
      offPeakDiscount: {
        rate: 0.5,
        utcOffsetMinutes: 480,
        peakDays: [1, 2, 3, 4, 5],
        peakHours: [
          [9, 12],
          [14, 18],
        ],
      },
    };
    const schedule = flash.offPeakDiscount;
    currentCatalogModels = [...currentCatalogModels, flash];
    const synced = await sync();
    expect(synced).toMatchObject({ added: 0, updated: 1 });
    const ref = (m: { provider: string; modelId: string }) =>
      m.provider === "penguin-go" && m.modelId === "deepseek-flash";
    // The file holds the platform's list price, which is the catalog's only to six decimals.
    expect(synced.models.find(ref)).toMatchObject({
      pricing: { cacheRead: 0.00571428571429, cacheWrite: 0.285714285714, output: 1.14285714286 },
      discount: 0.4,
      offPeak: schedule,
    });

    // Requests Penguin Go billed (the key's balance delta, in CNY; the Harness prices in USD at
    // 7 per USD): 4,734 uncached input and 12 output Tokens at 16:49 Beijing on a Monday cost
    // CNY 0.0057384; the same at 19:00 bills half of it. The Harness rounds each rate to six
    // decimals of a USD, which is the only gap.
    const tiered = (await t.deps.projectConfigService.getPricing(
      projectId,
      "penguin-go",
      "deepseek-flash",
    ))!;
    const request = { cacheRead: 0, cacheWrite: 4_734, output: 12 };
    const cny = (at: string) =>
      requestCostUsd(request, ratesAt(tiered, "penguin-go", "deepseek-flash", new Date(at))) * 7;
    expect(cny("2026-12-14T08:49:33Z")).toBeCloseTo(0.0057384, 7);
    expect(cny("2026-12-14T11:00:00Z")).toBeCloseTo(0.0057384 / 2, 7);
    expect(await sync()).toMatchObject({ added: 0, updated: 0 });

    // A new price is not the price the platform's schedule was synced against.
    const table = (await models()).models.map((m) =>
      ref(m)
        ? {
            provider: m.provider,
            modelId: m.modelId,
            pricing: { cacheRead: 0.01, cacheWrite: 0.3, output: 1.2 },
          }
        : {
            provider: m.provider,
            modelId: m.modelId,
            ...(m.pricing ? { pricing: m.pricing } : {}),
          },
    );
    expect((await owner.put(`/api/projects/${projectId}/models`, { models: table })).status).toBe(
      200,
    );
    const edited = (await models()).models.find(ref);
    expect(edited).not.toHaveProperty("offPeak");
    expect(edited).not.toHaveProperty("discount");
    const flat = (await t.deps.projectConfigService.getPricing(
      projectId,
      "penguin-go",
      "deepseek-flash",
    ))!;
    expect(flat.offPeak).toEqual(flat.peak);

    await sync();
    expect((await models()).models.find(ref)).toMatchObject({ offPeak: schedule });
    const restore = await owner.post(`/api/projects/${projectId}/models/sync-presets`, {
      mode: "restore",
    });
    expect(restore.status).toBe(200);
    expect((await models()).models.find(ref)).not.toHaveProperty("offPeak");
    await sync();
    expect((await models()).models.find(ref)).toMatchObject({ offPeak: schedule });
  });

  it("names the group's presets the platform's catalog does not list, which the sync cannot add", async () => {
    await authorize();
    const NANO_BANANA = "gemini-nano-banana-2.1";
    // Nothing is missing yet: every preset is in the table.
    expect(await sync()).not.toHaveProperty("unlisted");
    const table = (await models()).models
      .filter((m) => !(m.provider === "penguin-go" && m.modelId === NANO_BANANA))
      .map((m) => ({
        provider: m.provider,
        modelId: m.modelId,
        ...(m.pricing ? { pricing: m.pricing } : {}),
      }));
    expect((await owner.put(`/api/projects/${projectId}/models`, { models: table })).status).toBe(
      200,
    );
    const synced = await sync();
    expect(synced.unlisted).toEqual([NANO_BANANA]);
    expect(
      synced.models.some((m) => m.provider === "penguin-go" && m.modelId === NANO_BANANA),
    ).toBe(false);
    // "Add new models" adds it, and the next sync has nothing left to name.
    const add = await owner.post(`/api/projects/${projectId}/models/sync-presets`, { mode: "add" });
    expect(add.status).toBe(200);
    expect(
      (await models()).models.some((m) => m.provider === "penguin-go" && m.modelId === NANO_BANANA),
    ).toBe(true);
    expect(await sync()).not.toHaveProperty("unlisted");
  });

  it("a platform model is stored against the group's table field by field: a group pointed at a proxy takes a new model along with its key, and a field the table lacks is written on the model", async () => {
    // The user pointed the group at a proxy.
    expect(
      (
        await owner.put(`/api/projects/${projectId}/models/providers/penguin-go`, {
          baseUrl: "https://relay-proxy.example/api",
        })
      ).status,
    ).toBe(200);
    expect((await authorize()).status).toBe("completed");
    const future = (await models()).models.find((model) => model.modelId === "deepseek-future")!;
    // Stored bare of an endpoint and protocol, following the proxy and MMSP group defaults.
    expect(future.clientType).toBeUndefined();
    expect(future.effective.clientType).toBe("mmsp");
    expect(future).not.toHaveProperty("credential");
    expect(future.effective).toMatchObject({
      baseUrl: "https://relay-proxy.example/api",
      baseUrlSource: "provider",
      apiKeySource: "provider",
      apiKeyMasked: "sk-p…0001",
    });

    // The user cleared the group's endpoint: a model listed after that carries the
    // platform's own, instead of falling to the client's default endpoint.
    expect(
      (
        await owner.put(`/api/projects/${projectId}/models/providers/penguin-go`, {
          baseUrl: null,
        })
      ).status,
    ).toBe(200);
    currentCatalogModels.push({
      provider: "google",
      modelId: "gemini-future",
      displayName: "Gemini Future",
      contextWindow: 1_048_576,
      maxOutputTokens: 65_536,
      supportsVision: true,
      pricing: { unit: "usd_per_mtok", cacheRead: 0.05, cacheWrite: 0.25, output: 1 },
      recommendedRoute: { protocol: "google-generative-language", endpoint: "google" },
    });
    const synced = await sync();
    expect(synced.added).toBe(1);
    const gemini = synced.models.find((model) => model.modelId === "gemini-future")!;
    expect(gemini.clientType).toBeUndefined();
    expect(gemini.effective.clientType).toBe("mmsp");
    expect(gemini.credential).toEqual({ baseUrl: "https://go.penguin.ooo/api/v1" });
    // The model the proxy took along is unchanged.
    expect(synced.models.find((model) => model.modelId === "deepseek-future")).not.toHaveProperty(
      "credential",
    );
  });

  it("Disconnect clears the group key: the group's models stop using it, a sync asks for authorization again, and every model stays", async () => {
    expect((await authorize()).status).toBe("completed");
    const authorized = await models();
    const res = await owner.put(`/api/projects/${projectId}/models/providers/penguin-go`, {
      clearApiKey: true,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as ModelsResponse;
    expect(body.providers["penguin-go"]).toEqual({
      baseUrl: "https://go.penguin.ooo/api/v1",
      clientType: "mmsp",
    });
    const rows = body.models.filter((model) => model.provider === "penguin-go");
    expect(rows.map((model) => model.modelId)).toEqual(
      authorized.models.filter((m) => m.provider === "penguin-go").map((m) => m.modelId),
    );
    expect(rows.some((model) => model.effective.apiKeySource === "provider")).toBe(false);
    const syncAfter = await owner.post(`${base()}/sync`, {});
    expect(syncAfter.status).toBe(409);
    expect(await syncAfter.json()).toMatchObject({
      error: { code: "platform_reauthorization_required" },
    });
    const raw = await t.deps.projectConfigService.readRaw(projectId);
    expect(JSON.stringify(raw)).not.toContain("sk-penguin-go-secret-0001");
  });

  it("preserves the platform start backoff as HTTP 429 with Retry-After", async () => {
    stubFetch(() => json(429, { error: "rate_limited", retryAfterSeconds: 7 }));

    const response = await owner.post(`/api/projects/${projectId}/platform-auth/start`, {});
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("7");
    expect(await response.json()).toMatchObject({ error: { code: "platform_rate_limited" } });
  });
});
