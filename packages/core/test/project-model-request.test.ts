/**
 * How a Project model request reports its end to the host (ProjectModelRequestEnd).
 *
 * - Given an image request whose provider reports text and image Tokens and a billed call, when
 *   it completes, then the end reports each bucket as one number — its Tokens, the call left
 *   out — and the same usage split by modality beside it.
 * - Given a request that reports no usage, when it completes, then both are null.
 * - Given Seedream 5.5 on OpenRouter and a prompt with a reference image, when the request is
 *   made, then the image reaches OpenRouter's images endpoint as an `input_references` entry, and
 *   the usage counts it as 1,000 image prompt Tokens beside the 1,000 of the image made.
 *
 * - Given Penguin Go (the `mmsp` client) reporting an image request's usage split by modality,
 *   then each modality's Tokens and the billed call reach the record and are priced at their own
 *   rates; given a Penguin Go server still on MMSP 0.5, which sends each bucket as one number, then
 *   those numbers arrive as text Tokens (MMSP's client converts them) and are priced as text.
 *
 * The model boundary is a loopback MMSP server (`client_type = "mmsp"`), and for the image client
 * the fetch it posts through (no request leaves the process).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  streamProjectModel,
  usageToTokenCounts,
  type ProjectModelRequestEnd,
} from "@prismshadow/penguin-core";
import { usageCostUsd, type UsageRates } from "../src/state/usage-cost.js";
import { startMmspServer, textReply, type MmspServer } from "./fixtures/mmsp-server.js";

const MODEL = { provider: "custom", model_id: "tool-model" };

const bucket = (over: { text?: number; image?: number; tool?: number }) => ({
  text: 0,
  image: 0,
  video: 0,
  audio: 0,
  tool: 0,
  ...over,
});

let server: MmspServer | undefined;

afterEach(async () => {
  await server?.close();
  server = undefined;
  vi.unstubAllGlobals();
});

async function requestEnd(usage: Record<string, unknown> | null): Promise<ProjectModelRequestEnd> {
  server = await startMmspServer(() => textReply("done", usage));
  const ends: ProjectModelRequestEnd[] = [];
  const events = streamProjectModel(
    {
      config: {
        models: [{ ...MODEL, client_type: "mmsp", base_url: server.baseUrl, api_key: "k" }],
      },
      model: MODEL,
      messages: [{ role: "user", content_items: [{ type: "text.done", text: "draw" }] }],
    },
    (end) => {
      ends.push(end);
    },
  );
  for await (const _ of events) {
    // drain
  }
  expect(ends).toHaveLength(1);
  return ends[0]!;
}

describe("a Project model request's end", () => {
  it("reports one number per bucket and the split by modality beside it", async () => {
    const usage = {
      cached_tokens: bucket({ text: 5 }),
      prompt_tokens: bucket({ text: 12, image: 300 }),
      thoughts_tokens: null,
      response_tokens: bucket({ text: 40, image: 1000, tool: 2 }),
    };
    const end = await requestEnd(usage);
    expect(end.status).toBe("completed");
    expect(end.usage).toEqual({
      cached_tokens: 5,
      prompt_tokens: 312,
      thoughts_tokens: null,
      response_tokens: 1040,
    });
    expect(end.usageByModality).toEqual(usage);
  });

  it("reports neither when the provider reports no usage", async () => {
    const end = await requestEnd(null);
    expect(end.status).toBe("completed");
    expect(end.usage).toBeNull();
    expect(end.usageByModality).toBeNull();
  });
});

describe("a Penguin Go request's usage", () => {
  /** Penguin Go's image model as a Project prices it: text, image output, and a per-call price. */
  const RATES: UsageRates = {
    cacheRead: 0.5,
    cacheWrite: 2,
    output: 8,
    image: { output: 30 },
    tool: { output: 0.01 },
  };

  /** The record a request's end becomes, and what it costs at RATES. */
  async function priced(usage: Record<string, unknown>) {
    const end = await requestEnd(usage);
    const counts = usageToTokenCounts(end.usageByModality!);
    return {
      counts,
      cost: usageCostUsd(
        {
          cacheRead: counts.cache_read,
          cacheWrite: counts.cache_write,
          output: counts.output,
          ...(counts.modalities !== undefined ? { modalities: counts.modalities } : {}),
        },
        RATES,
      ),
    };
  }

  it("prices each modality's Tokens and the billed call at their own rates", async () => {
    const { counts, cost } = await priced({
      cached_tokens: bucket({ text: 1_000 }),
      prompt_tokens: bucket({ text: 2_000, image: 1_000 }),
      thoughts_tokens: null,
      response_tokens: bucket({ text: 100, image: 4_000, tool: 1 }),
    });
    expect(counts.modalities).toEqual({
      cache_read: bucket({ text: 1_000 }),
      cache_write: bucket({ text: 2_000, image: 1_000 }),
      output: bucket({ text: 100, image: 4_000, tool: 1 }),
    });
    // Image prompt Tokens have no price of their own and take the text one; image output does.
    const usd = (1_000 * 0.5 + 3_000 * 2 + 100 * 8 + 4_000 * 30) / 1e6 + 0.01;
    expect(cost).toBeCloseTo(usd, 12);
  });

  it("reads a server still on MMSP 0.5, one number per bucket, as text Tokens", async () => {
    const { counts, cost } = await priced({
      cached_tokens: 1_000,
      prompt_tokens: 2_000,
      thoughts_tokens: 50,
      response_tokens: 150,
    });
    expect(counts).toEqual({ cache_read: 1_000, cache_write: 2_000, output: 200, total: 3_200 });
    expect(cost).toBeCloseTo((1_000 * 0.5 + 2_000 * 2 + 200 * 8) / 1e6, 12);
  });
});

describe("a reference image sent to Seedream 5.5", () => {
  it("reaches OpenRouter as an input reference and is counted as image prompt Tokens", async () => {
    const reference = Buffer.from("reference-image-bytes");
    const made = Buffer.from("generated-image-bytes").toString("base64");
    const posted: { url: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal("fetch", async (input: unknown, init?: { body?: unknown }) => {
      const url = input instanceof Request ? input.url : String(input);
      const raw = input instanceof Request ? await input.text() : String(init?.body ?? "");
      posted.push({ url, body: JSON.parse(raw) as Record<string, unknown> });
      return new Response(JSON.stringify({ created: 1, data: [{ b64_json: made }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    const model = { provider: "openrouter", model_id: "bytedance-seed/seedream-5-5" };
    const ends: ProjectModelRequestEnd[] = [];
    const events = streamProjectModel(
      {
        config: {
          models: [
            {
              ...model,
              client_type: "openai-image",
              base_url: "https://openrouter.ai/api/v1",
              api_key: "k",
            },
          ],
        },
        model,
        messages: [
          {
            role: "user",
            content_items: [
              { type: "text.done", text: "the same cat, in watercolour" },
              { type: "inline_data.done", mime_type: "image/png", data: reference },
            ],
          },
        ],
      },
      (end) => {
        ends.push(end);
      },
    );
    for await (const _ of events) {
      // drain
    }

    expect(posted).toHaveLength(1);
    expect(posted[0]!.url).toBe("https://openrouter.ai/api/v1/images/generations");
    expect(posted[0]!.body.input_references).toEqual([
      {
        type: "image_url",
        image_url: { url: `data:image/png;base64,${reference.toString("base64")}` },
      },
    ]);
    expect(ends[0]!.status).toBe("completed");
    expect(ends[0]!.usageByModality?.prompt_tokens).toMatchObject({ text: 0, image: 1000 });
    expect(ends[0]!.usageByModality?.response_tokens).toMatchObject({ image: 1000 });
  });
});
