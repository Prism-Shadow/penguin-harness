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
 * The model boundary is a loopback MMSP server (`client_type = "mmsp"`), and for the image client
 * the fetch it posts through (no request leaves the process).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { streamProjectModel, type ProjectModelRequestEnd } from "@prismshadow/penguin-core";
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
