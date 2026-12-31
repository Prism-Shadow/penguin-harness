/**
 * Where core builds an MMSP client (llm/model-client.ts), against the real AutoLLMClient: what is
 * under test is what MMSP's clients do with the values core hands them, so nothing fakes the
 * MMSP boundary; only `fetch` is stubbed, and the environment is set per test (PRN-021: the
 * environment-key rule is MMSP's, and core keeps no copy of it).
 *
 * - Given a model with no key and a base URL other than its client's default endpoint, building
 *   its client fails before any request with a ModelCredentialError that says "API key" (what
 *   hosts classify a missing credential by) and names the model, the URL and the client's
 *   variables, whatever the environment holds.
 * - Given no key anywhere and no base URL, the refusal names the model and the variable, and no
 *   address: there is none to name.
 * - Given no key and the client's own default endpoint, or no base URL, the client is built and
 *   reads its variable: a listing of the default endpoint goes out with the environment's key.
 * - Given no key and another base URL, an endpoint listing is refused before any request, with
 *   the listing's own message.
 * - Given the mmsp client with a base URL and no key, the open MMSP server is listed keyless,
 *   even with MMSP_API_KEY set.
 * - Given any other construction failure, it passes through unchanged.
 * - Given an OpenAI-compatible endpoint that refuses `max_completion_tokens`, the same request goes
 *   out once more with `max_tokens`, and later ones with it at once; after any other refusal
 *   nothing is sent again, and a refusal of the limit's value is shown as it came.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { GenerativeModel } from "../src/llm/generative-model.js";
import { listEndpointModels } from "../src/llm/list-models.js";
import { ModelCredentialError } from "../src/llm/model-client.js";
import { userText } from "../src/index.js";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** A `fetch` that answers every request with a one-model listing, recording what it was sent. */
function stubListingFetch() {
  const fetchMock = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
    Response.json({ object: "list", data: [{ id: "m-1" }] }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** The error building a model's client throws, or undefined when it builds. */
function buildError(config: { modelId: string; baseUrl?: string; clientType?: string }) {
  try {
    new GenerativeModel({ ...config, tools: [] });
    return undefined;
  } catch (err) {
    return err;
  }
}

describe("building a model's client: MMSP decides what a missing key means", () => {
  it("a keyless model sent to another base URL is refused at construction, in the Project config's terms", () => {
    vi.stubEnv("DEEPSEEK_API_KEY", "sk-deepseek-env");
    for (const baseUrl of ["https://gw.example/v1", "https://proxy.example/deepseek"]) {
      const err = buildError({ modelId: "deepseek-flash", baseUrl });
      expect(err, baseUrl).toBeInstanceOf(ModelCredentialError);
      const message = (err as Error).message;
      expect(message).toMatch(/API key/);
      for (const part of ["deepseek-flash", baseUrl, "DEEPSEEK_API_KEY", "DEEPSEEK_BASE_URL"]) {
        expect(message, part).toContain(part);
      }
    }
    // A pinned protocol names its own client's variables.
    const pinned = buildError({
      modelId: "glm-5.3",
      clientType: "openai-chat",
      baseUrl: "https://gw.example/v1",
    });
    expect(pinned).toBeInstanceOf(ModelCredentialError);
    expect((pinned as Error).message).toContain("OPENAI_API_KEY");
  });

  it("a keyless model on its client's default endpoint, or with no base URL, is built", () => {
    vi.stubEnv("DEEPSEEK_API_KEY", "sk-deepseek-env");
    for (const baseUrl of [undefined, "https://api.deepseek.com", "https://API.deepseek.com/"]) {
      expect(buildError({ modelId: "deepseek-flash", baseUrl }), String(baseUrl)).toBeUndefined();
    }
  });

  it("a keyless model on its default endpoint with no key in the environment says only what to set", () => {
    vi.stubEnv("DEEPSEEK_API_KEY", undefined);
    vi.stubEnv("DEEPSEEK_BASE_URL", undefined);
    const err = buildError({ modelId: "deepseek-flash" });
    expect(err).toBeInstanceOf(ModelCredentialError);
    const message = (err as Error).message;
    expect(message).toMatch(/deepseek-flash has no API key/);
    expect(message).toContain("DEEPSEEK_API_KEY");
    // There is no address to name, and none for the user to clear.
    expect(message).not.toMatch(/null|undefined|base URL/i);
  });

  it("any other construction failure passes through unchanged", () => {
    const err = buildError({ modelId: "m", clientType: "not-a-client" });
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(ModelCredentialError);
    expect((err as Error).message).toMatch(/Unknown client type/);
  });
});

describe("listEndpointModels on the wire: the key and base URL go to MMSP as given", () => {
  it("a keyless listing of the client's default endpoint goes out with the environment's key", async () => {
    vi.stubEnv("OPENAI_API_KEY", "sk-openai-env");
    const fetchMock = stubListingFetch();
    const models = await listEndpointModels({
      clientType: "openai-chat",
      baseUrl: "https://api.openai.com/v1",
    });
    expect(models).toEqual(["m-1"]);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe("https://api.openai.com/v1/models");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer sk-openai-env");
  });

  it("a keyless listing of another base URL is refused before any request", async () => {
    vi.stubEnv("OPENAI_API_KEY", "sk-openai-env");
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-anthropic-env");
    const fetchMock = stubListingFetch();
    for (const [clientType, baseUrl] of [
      ["openai-chat", "https://gw.example.com/v1"],
      ["ant-messages", "http://127.0.0.1:8000"],
    ] as const) {
      const err = await listEndpointModels({ clientType, baseUrl }).catch((e: unknown) => e);
      expect(err, baseUrl).toBeInstanceOf(ModelCredentialError);
      expect((err as Error).message).toBe(
        `No API key for ${baseUrl}: enter the endpoint's API key.`,
      );
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("an open MMSP server is listed with no key on the wire", async () => {
    vi.stubEnv("MMSP_API_KEY", "sk-mmsp-env");
    const fetchMock = stubListingFetch();
    const models = await listEndpointModels({
      clientType: "mmsp",
      baseUrl: "http://127.0.0.1:25752/v1",
    });
    expect(models).toEqual(["m-1"]);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe("http://127.0.0.1:25752/v1/models");
    expect(new Headers(init?.headers).has("authorization")).toBe(false);
  });
});

describe("an endpoint that refuses max_completion_tokens", () => {
  type Body = Record<string, unknown>;

  /** An endpoint that answers `refusal(body)` with a 400, and any other request with "Hello". */
  function stubEndpoint(refusal: (body: Body) => string | undefined) {
    const bodies: Body[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string) as Body;
      bodies.push(body);
      const message = refusal(body);
      if (message !== undefined) return Response.json({ error: { message } }, { status: 400 });
      const chunk = {
        choices: [{ index: 0, delta: { content: "Hello" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 },
      };
      return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, {
        headers: { "content-type": "text/event-stream" },
      });
    });
    return bodies;
  }

  /** One turn of a new client; what is remembered of an endpoint goes by its model's id. */
  async function turn(modelId: string) {
    const model = new GenerativeModel({
      modelId,
      baseUrl: "https://gw.example/v1",
      apiKey: "sk-test",
      clientType: "openai-chat",
      maxTokens: 500,
      tools: [],
    });
    const stream = model.streamGenerate({ newMessages: [userText("Hi")] });
    let step = await stream.next();
    while (!step.done) step = await stream.next();
    return step.value;
  }

  const limits = (bodies: Body[]) =>
    bodies.map(({ max_tokens, max_completion_tokens }) => ({ max_tokens, max_completion_tokens }));

  it("gets the same request once more with max_tokens, and later ones with it at once", async () => {
    const bodies = stubEndpoint((body) =>
      "max_completion_tokens" in body
        ? "max_tokens and max_completion_tokens cannot be set at the same time"
        : undefined,
    );
    expect((await turn("gateway")).status).toBe("completed");
    expect(limits(bodies)).toEqual([{ max_completion_tokens: 500 }, { max_tokens: 500 }]);
    const [{ max_completion_tokens: _, ...first }, { max_tokens: __, ...second }] = bodies as [
      Body,
      Body,
    ];
    expect(second).toEqual(first);

    expect((await turn("gateway")).status).toBe("completed");
    expect(limits(bodies.slice(2))).toEqual([{ max_tokens: 500 }]);
  });

  it("sends nothing again after another refusal", async () => {
    const bodies = stubEndpoint(() => "context length exceeded");
    expect(JSON.stringify(await turn("too-long"))).toContain("context length exceeded");
    expect(limits(bodies)).toEqual([{ max_completion_tokens: 500 }]);
  });

  it("shows the first refusal when it was about the value, not the field", async () => {
    stubEndpoint((body) =>
      "max_completion_tokens" in body
        ? "max_completion_tokens is too large: 500"
        : "Unsupported parameter: use 'max_completion_tokens' instead",
    );
    expect(JSON.stringify(await turn("small"))).toContain("is too large: 500");
  });
});
