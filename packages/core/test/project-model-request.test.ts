/**
 * How a Project model request reports its end to the host (ProjectModelRequestEnd).
 *
 * - Given an image request whose provider reports text and image Tokens and a billed call, when
 *   it completes, then the end reports each bucket as one number — its Tokens, the call left
 *   out — and the same usage split by modality beside it.
 * - Given a request that reports no usage, when it completes, then both are null.
 *
 * The model boundary is a loopback MMSP server (`client_type = "mmsp"`).
 */
import { afterEach, describe, expect, it } from "vitest";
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
