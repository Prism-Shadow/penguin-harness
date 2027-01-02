/**
 * Penguin Go key delivery, as the service speaks it: what a delivery must look like to be
 * accepted, and the single-delivery local retry the flow keeps.
 *
 * - A delivery is accepted only for this client with a connection API key; its models are
 *   normalized to their list price with the promotion stored beside it, and a delivery with a
 *   malformed model (no output length, a negative or non-USD price) is refused.
 * - A model's whole price table is taken — modality tables and the per-call price beside the
 *   text prices — and a promotion takes its fraction off every one of them: a billed table that
 *   is not the list table less the fraction, price for price, is refused.
 * - A model's peak/off-peak schedule (Penguin Go's DeepSeek rows) travels with its peak list
 *   price; a malformed schedule (a fractional hour, a day out of range, a rate of 1) refuses the
 *   delivery, since its numbers end up in the cost aggregations' SQL.
 * - A stored key the platform rejects asks for reauthorization and applies nothing.
 * - A failed write retries with the key already claimed, without polling the platform again.
 * - A rate-limited poll stays pending and polls again only after the platform's backoff.
 * - A flow the user cancels while a poll is in flight applies nothing.
 *
 * The routes that drive this service (the owner gate, the catalog's models written through the
 * Project config, the default offer, the sync endpoint) mount the full server app and stay with
 * the server suite. No test here reaches the network: the platform is the suite's fetch fake.
 */
import { describe, expect, it, vi } from "vitest";
import { PlatformAuthService, platformConnection } from "../src/platform-auth-service.js";
import { fakeFetch, jsonResponse } from "./fixtures/fetch.js";

const json = (status: number, body: unknown): Response => jsonResponse(body, status);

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

describe("Penguin Go key delivery validation", () => {
  it("accepts only the expected client and connection API key", () => {
    const connection = platformConnection(deliveryBody);
    expect(connection).toMatchObject({
      apiKey: "sk-penguin-go-secret-0001",
      catalog: {
        models: [
          {
            modelId: "gemini-3.8-flash",
            clientType: "mmsp",
            // A promoted model normalizes to its list price, which is what a Project stores,
            // and the fraction off it; the billed price is only checked against the two.
            pricing: {
              unit: "usd_per_mtok",
              cacheRead: 0,
              cacheWrite: 1.25,
              output: 10,
            },
            discount: 0.5,
          },
          {
            modelId: "deepseek-future",
            clientType: "mmsp",
            pricing: { unit: "usd_per_mtok", cacheRead: 0.03, cacheWrite: 0.15, output: 0.6 },
          },
        ],
      },
    });
    expect(connection.catalog.models[0]).not.toHaveProperty("listPricing");
    expect(connection.catalog.models[1]).not.toHaveProperty("discount");
    expect(() => platformConnection({ ...deliveryBody, client: { id: "another-client" } })).toThrow(
      "another client",
    );
    expect(() =>
      platformConnection({
        ...deliveryBody,
        connection: { ...deliveryBody.connection, apiKey: "" },
      }),
    ).toThrow("invalid API key");
    expect(() =>
      platformConnection({
        ...deliveryBody,
        connection: {
          ...deliveryBody.connection,
          models: [{ ...deliveryBody.connection.models[0], maxOutputTokens: 0 }],
        },
      }),
    ).toThrow("maximum output length");
    expect(() =>
      platformConnection({
        ...deliveryBody,
        connection: {
          ...deliveryBody.connection,
          models: [
            {
              ...deliveryBody.connection.models[0]!,
              pricing: {
                ...deliveryBody.connection.models[0]!.pricing,
                output: -1,
              },
            },
          ],
        },
      }),
    ).toThrow("invalid effective output price");
    expect(() =>
      platformConnection({
        ...deliveryBody,
        connection: {
          ...deliveryBody.connection,
          models: [
            {
              ...deliveryBody.connection.models[0]!,
              pricing: {
                ...deliveryBody.connection.models[0]!.pricing,
                unit: "cny_per_mtok",
              },
            },
          ],
        },
      }),
    ).toThrow("unsupported effective pricing unit");
  });
});

describe("Penguin Go price tables", () => {
  /** A delivery of one model priced as given. */
  const delivering = (prices: Record<string, unknown>) => ({
    ...deliveryBody,
    connection: {
      ...deliveryBody.connection,
      models: [{ ...deliveryBody.connection.models[1]!, ...prices }],
    },
  });
  const text = { unit: "usd_per_mtok", cacheRead: 0.1, cacheWrite: 1, output: 4 };

  it("takes the modality tables and the per-call price with the text prices", () => {
    const connection = platformConnection(
      delivering({
        pricing: {
          ...text,
          image: { cacheWrite: 2, output: 30 },
          audio: { cacheRead: 0.2 },
          tool: { output: 0.014 },
        },
      }),
    );
    expect(connection.catalog.models[0]!.pricing).toEqual({
      ...text,
      image: { cacheWrite: 2, output: 30 },
      audio: { cacheRead: 0.2 },
      tool: { output: 0.014 },
    });
  });

  it("stores a promoted model's whole list table and checks every price against it", () => {
    const list = { ...text, image: { output: 30 }, tool: { output: 0.01 } };
    const billed = {
      unit: "usd_per_mtok",
      cacheRead: 0.05,
      cacheWrite: 0.5,
      output: 2,
      image: { output: 15 },
      tool: { output: 0.005 },
    };
    const promoted = platformConnection(
      delivering({ pricing: billed, listPricing: list, discount: 0.5 }),
    );
    expect(promoted.catalog.models[0]).toMatchObject({ pricing: list, discount: 0.5 });
    // A modality price the billed table does not discount, or leaves out, is inconsistent.
    expect(() =>
      platformConnection(
        delivering({
          pricing: { ...billed, image: { output: 30 } },
          listPricing: list,
          discount: 0.5,
        }),
      ),
    ).toThrow("inconsistent discount metadata");
    expect(() =>
      platformConnection(
        delivering({
          pricing: { ...billed, tool: undefined },
          listPricing: list,
          discount: 0.5,
        }),
      ),
    ).toThrow("inconsistent discount metadata");
  });

  it("refuses a malformed modality or per-call price", () => {
    expect(() => platformConnection(delivering({ pricing: { ...text, video: 3 } }))).toThrow(
      "invalid effective video prices",
    );
    expect(() =>
      platformConnection(delivering({ pricing: { ...text, image: { output: -1 } } })),
    ).toThrow("invalid effective image output price");
    expect(() => platformConnection(delivering({ pricing: { ...text, tool: {} } }))).toThrow(
      "invalid effective tool call price",
    );
  });
});

describe("a platform model's peak/off-peak schedule", () => {
  /** Penguin Go's DeepSeek V4.1 Flash as its catalog listed it (read 2026-12-14). */
  const scheduled = {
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
  const deliver = (model: unknown) =>
    platformConnection({
      ...deliveryBody,
      connection: { ...deliveryBody.connection, models: [model] },
    });

  it("is kept beside the peak list price and the promotion", () => {
    expect(deliver(scheduled).catalog.models[0]).toMatchObject({
      modelId: "deepseek-flash",
      pricing: { cacheRead: 0.00571428571429, cacheWrite: 0.285714285714, output: 1.14285714286 },
      discount: 0.4,
      offPeak: {
        rate: 0.5,
        utcOffsetMinutes: 480,
        peakDays: [1, 2, 3, 4, 5],
        peakHours: [
          [9, 12],
          [14, 18],
        ],
      },
    });
    // A model sent without one has one price all day.
    for (const model of deliveryBody.connection.models) {
      expect(deliver(model).catalog.models[0]).not.toHaveProperty("offPeak");
    }
  });

  it("refuses the delivery when the schedule is malformed", () => {
    for (const offPeakDiscount of [
      { ...scheduled.offPeakDiscount, rate: 1 },
      { ...scheduled.offPeakDiscount, utcOffsetMinutes: 480.5 },
      { ...scheduled.offPeakDiscount, peakDays: [0, 1] },
      { ...scheduled.offPeakDiscount, peakDays: [1, 1] },
      { ...scheduled.offPeakDiscount, peakHours: [[9.5, 12]] },
      { ...scheduled.offPeakDiscount, peakHours: [[12, 9]] },
      { ...scheduled.offPeakDiscount, peakHours: "9-12" },
      "half price at night",
    ]) {
      expect(
        () => deliver({ ...scheduled, offPeakDiscount }),
        JSON.stringify(offPeakDiscount),
      ).toThrow("invalid off-peak schedule");
    }
  });
});

describe("single-delivery local retry", () => {
  it("requires reauthorization when the stored platform key is rejected", async () => {
    const applyCatalog = vi.fn();
    const service = new PlatformAuthService({
      origin: "https://token.penguin.ooo",
      getKey: async () => "revoked-key",
      applyCatalog,
      fetchImpl: fakeFetch(() => json(401, { error: "Invalid API key" })).fetch,
    });

    await expect(service.sync("p1")).rejects.toMatchObject({
      status: 409,
      code: "platform_reauthorization_required",
    });
    expect(applyCatalog).not.toHaveBeenCalled();
  });

  /** The platform's two device-flow endpoints: `start` succeeds, `poll` answers as told. */
  const platform = (poll: (n: number) => Response | Promise<Response>, now = () => Date.now()) => {
    let polls = 0;
    const fake = fakeFetch((call) => {
      if (new URL(call.url).pathname.endsWith("/start")) {
        return json(201, { expiresAt: new Date(now() + 60_000).toISOString() });
      }
      // The claim is read from the answer itself: a redirect must never be followed to it.
      expect(call.init?.redirect).toBe("manual");
      polls += 1;
      return poll(polls);
    });
    return { fetch: fake.fetch, polls: () => polls };
  };

  it("reuses the key after a failed write without polling the platform again", async () => {
    let applies = 0;
    const flow = platform(() => json(200, deliveryBody));
    const service = new PlatformAuthService({
      origin: "https://token.penguin.ooo",
      getKey: async () => undefined,
      applyCatalog: async () => {
        applies += 1;
        if (applies === 1) throw new Error("disk busy");
        return { added: 0, updated: 0, applied: 5 };
      },
      fetchImpl: flow.fetch,
    });
    const started = await service.start({ projectId: "p1", userId: "u1" });
    expect(
      await service.status({ flowId: started.flowId, projectId: "p1", userId: "u1" }),
    ).toMatchObject({ status: "apply_failed", error: "apply_failed" });
    expect(
      await service.retryApply({ flowId: started.flowId, projectId: "p1", userId: "u1" }),
    ).toMatchObject({ status: "completed", applied: 5, changed: true });
    expect(flow.polls()).toBe(1);
    expect(applies).toBe(2);
  });

  it("keeps a rate-limited poll pending and retries after the platform backoff", async () => {
    let now = 1_000;
    const flow = platform(
      (n) =>
        n === 1
          ? json(429, { error: "rate_limited", retryAfterSeconds: 2 })
          : json(200, deliveryBody),
      () => now,
    );
    const service = new PlatformAuthService({
      origin: "https://token.penguin.ooo",
      clock: { now: () => new Date(now) },
      getKey: async () => undefined,
      applyCatalog: async () => ({ added: 0, updated: 0, applied: 5 }),
      fetchImpl: flow.fetch,
    });
    const started = await service.start({ projectId: "p1", userId: "u1" });

    expect(await service.status({ flowId: started.flowId, projectId: "p1", userId: "u1" })).toEqual(
      { status: "pending" },
    );
    now += 1_999;
    expect(await service.status({ flowId: started.flowId, projectId: "p1", userId: "u1" })).toEqual(
      { status: "pending" },
    );
    expect(flow.polls()).toBe(1);

    now += 1;
    expect(
      await service.status({ flowId: started.flowId, projectId: "p1", userId: "u1" }),
    ).toMatchObject({ status: "completed", applied: 5, changed: true });
    expect(flow.polls()).toBe(2);
  });

  it("does not apply a claimed key when the user cancels while polling", async () => {
    let releasePoll!: (response: Response) => void;
    let markPollStarted!: () => void;
    const pollStarted = new Promise<void>((resolve) => {
      markPollStarted = resolve;
    });
    const applyCatalog = vi.fn(async () => ({ added: 0, updated: 0, applied: 5 }));
    const service = new PlatformAuthService({
      origin: "https://token.penguin.ooo",
      getKey: async () => undefined,
      applyCatalog,
      fetchImpl: platform(() => {
        markPollStarted();
        return new Promise<Response>((resolve) => {
          releasePoll = resolve;
        });
      }).fetch,
    });
    const started = await service.start({ projectId: "p1", userId: "u1" });
    const status = service.status({ flowId: started.flowId, projectId: "p1", userId: "u1" });
    await pollStarted;

    service.cancel({ flowId: started.flowId, projectId: "p1", userId: "u1" });
    releasePoll(json(200, deliveryBody));

    await expect(status).resolves.toEqual({ status: "cancelled" });
    expect(applyCatalog).not.toHaveBeenCalled();
  });
});
