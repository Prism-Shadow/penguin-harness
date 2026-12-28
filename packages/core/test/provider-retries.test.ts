/**
 * One layer retries a chat turn's request, and it keeps to the wait a provider asks for
 * (llm/provider-retries.ts, the engine's ladder).
 *
 * - Given a provider that refuses a request (busy, or in trouble), when the model is asked once,
 *   then the provider hears of it once, by each family of client, also after the key changed;
 *   given nobody asks again above the model (a title), then its SDK does.
 * - Given a refusal that the SDK would have sent again (a 409, or any answer with
 *   `x-should-retry: true`), then the engine's ladder does; given a 409 with `false`, nobody does.
 * - Given the refusal says when to come back (seconds, a date, Google's body), then the outcome
 *   carries that wait and its message names it; given it says nothing, then neither.
 * - Given a wait longer than the ladder's own, then the engine waits that long and announces it;
 *   given a shorter one, then the ladder's stands.
 * - Given a wait longer than a run sits out, then the run ends on the failure at once.
 */
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ContextEngine } from "../src/engine/context-engine.js";
import { Environment } from "../src/environment/index.js";
import { GenerativeModel, userText } from "../src/index.js";
import type { GenerativeModelConfig, LLMInterface, LLMOutcome } from "../src/interfaces/index.js";
import { askedWaitMs } from "../src/llm/provider-retries.js";

describe("a provider that refuses a request", () => {
  let server: Server;
  let requests: number;
  let refusal: { status: number; headers: Record<string, string>; details?: object[] };
  let baseUrl: string;
  beforeEach(async () => {
    requests = 0;
    server = createServer((_, res) => {
      requests += 1;
      res.writeHead(refusal.status, { "content-type": "application/json", ...refusal.headers });
      res.end(
        JSON.stringify({ error: { type: "error", message: "not now", details: refusal.details } }),
      );
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(async () => {
    server.closeAllConnections();
    server.close();
    await once(server, "close");
  });

  const ask = async (model: GenerativeModel): Promise<LLMOutcome> => {
    const stream = model.streamGenerate({ newMessages: [userText("hello")] });
    for (;;) {
      const step = await stream.next();
      if (step.done) return step.value;
    }
  };
  const modelOf = (
    modelId: string,
    clientType: string,
    more: Partial<GenerativeModelConfig> = { callerRetries: true },
  ) => new GenerativeModel({ modelId, clientType, baseUrl, apiKey: "sk-test", tools: [], ...more });

  it.each([
    ["claude-sonnet-4-6", "anthropic-official"],
    ["gpt-5.4", "openai-official"],
    ["some-model", "openai-chat"],
    ["gemini-3.5-flash", "google-official"],
  ])("hears of one request once (%s over %s)", async (modelId, clientType) => {
    refusal = { status: 500, headers: {} };
    expect(await ask(modelOf(modelId, clientType))).toEqual({
      status: "retryable",
      errorCode: "network",
      errorMessage: expect.not.stringContaining("Retry-After"),
    });
    expect(requests).toBe(1);
    refusal = { status: 429, headers: { "retry-after": "90" } };
    const resolveApiKey = async () => "sk-another";
    expect(await ask(modelOf(modelId, clientType, { callerRetries: true, resolveApiKey }))).toEqual(
      {
        status: "retryable",
        errorCode: "rate_limited",
        errorMessage: expect.stringMatching(/ \(Retry-After: 90 s\)$/),
        retryAfterMs: 90_000,
      },
    );
    expect(requests).toBe(2);
  });

  it.each(["google-official", "google-genai"])(
    "keeps to the wait that Google's body asks for (%s)",
    async (clientType) => {
      const details = [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "12s" }];
      refusal = { status: 429, headers: {}, details };
      expect(await ask(modelOf("gemini-3.5-flash", clientType))).toMatchObject({
        errorCode: "rate_limited",
        retryAfterMs: 12_000,
      });
      expect(requests).toBe(1);
    },
  );

  it.each([
    ["claude-sonnet-4-6", "anthropic-official"],
    ["gpt-5.4", "openai-official"],
    ["some-model", "openai-chat"],
  ])(
    "is asked again for what its SDK asked again for (%s over %s)",
    async (modelId, clientType) => {
      const outcomeOf = async (status: number, again?: string) => {
        refusal = {
          status,
          headers: { "retry-after": "2", ...(again && { "x-should-retry": again }) },
        };
        const { status: ended, errorCode, retryAfterMs } = await ask(modelOf(modelId, clientType));
        return [ended, errorCode, retryAfterMs];
      };
      expect(await outcomeOf(409)).toEqual(["retryable", "network", 2_000]);
      expect(await outcomeOf(400, "true")).toEqual(["retryable", "network", 2_000]);
      expect(await outcomeOf(401, "true")).toEqual(["retryable", "auth", 2_000]);
      expect(await outcomeOf(409, "false")).toEqual(["fatal", "denied", undefined]);
      expect(await outcomeOf(400)).toEqual(["fatal", "rejected", undefined]);
      expect(await outcomeOf(401)).toEqual(["fatal", "auth", undefined]);
      // The engine outlasts these whatever the header says, as it did beside the SDKs.
      expect(await outcomeOf(429, "false")).toEqual(["retryable", "rate_limited", 2_000]);
      expect(await outcomeOf(503, "false")).toEqual(["retryable", "network", 2_000]);
      expect(requests).toBe(8);
    },
  );

  it("is asked again by the SDK for a request nobody above it repeats", async () => {
    refusal = { status: 500, headers: { "retry-after-ms": "1" } };
    await ask(modelOf("claude-sonnet-4-6", "anthropic-official", {}));
    expect(requests).toBeGreaterThan(1);
  });
});

it("reads the wait wherever the provider puts it", () => {
  const refused = (headers: unknown, message = "429") =>
    Object.assign(new Error(message), { headers });
  expect(askedWaitMs(refused(new Headers({ "retry-after-ms": "1500" })))).toBe(1500);
  const inAMinute = new Date(Date.now() + 60_000).toUTCString();
  const asked = askedWaitMs(new Error("wrapped", { cause: refused({ "retry-after": inAMinute }) }));
  expect(asked).toBeGreaterThan(55_000);
  expect(asked).toBeLessThanOrEqual(60_000);
  const google = '{"error":{"details":[{"@type":"google.rpc.RetryInfo","retryDelay":"34.5s"}]}}';
  expect(askedWaitMs(new Error(google))).toBe(34_500);
  for (const nothing of [
    new Error("socket hang up"),
    refused({ "retry-after": "0" }),
    refused(new Headers({ "retry-after": "soon" })),
    "text",
  ])
    expect(askedWaitMs(nothing)).toBeUndefined();
});

describe("the ladder", () => {
  let workspace: string;
  beforeEach(async () => {
    workspace = await mkdtemp(join(tmpdir(), "penguin-asked-wait-"));
  });
  afterEach(async () => {
    await rm(workspace, { recursive: true, force: true });
  });

  /** The waits announced on the way, `null` for an end with none; stopped at the first wait. */
  async function waitsAfter(retryAfterMs: number | undefined): Promise<(number | null)[]> {
    const stop = new AbortController();
    const llm: LLMInterface = {
      // eslint-disable-next-line require-yield
      async *streamGenerate() {
        return {
          status: "retryable",
          errorCode: "rate_limited",
          ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
        };
      },
    };
    const engine = new ContextEngine({
      llm,
      environment: new Environment({
        workspaceDir: workspace,
        toolConfig: { customTools: [], mcpServers: [] },
      }),
      reconnectBackoffMs: 2_000,
    });
    const waits: (number | null)[] = [];
    for await (const record of engine.run([userText("go")], {
      signal: stop.signal,
      approve: async () => "allow",
    })) {
      const { type, retry_in_ms: wait } = record.payload as { type?: string; retry_in_ms?: number };
      if (type !== "request_end") continue;
      waits.push(wait ?? null);
      stop.abort();
    }
    return waits;
  }

  it("waits as long as the provider asks, and no shorter than its own rung", async () => {
    expect(await waitsAfter(90_000)).toEqual([90_000]);
    expect(await waitsAfter(500)).toEqual([2_000]);
    expect(await waitsAfter(undefined)).toEqual([2_000]);
  });

  it("ends when the provider asks for more than a run sits out", async () => {
    expect(await waitsAfter(3 * 3_600_000)).toEqual([null]);
  });
});
