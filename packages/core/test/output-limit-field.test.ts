/**
 * An OpenAI-compatible endpoint that refuses the field our output limit goes out in, seen by a
 * model's caller and by the endpoint.
 *
 * - Given a gateway that adds a `max_tokens` of its own and refuses both, when a turn is sent, then
 *   the caller gets the whole answer and its usage, and the endpoint got the same request twice,
 *   the second with the limit as `max_tokens`.
 * - Given that model again, in the same client or another one, then its request goes out once, with
 *   `max_tokens`; another model on the same endpoint still starts with the default.
 * - Given an endpoint that takes the default, then it gets one request, with `max_completion_tokens`.
 * - Given an endpoint that calls the field unknown or unsupported, in any of the usual wordings,
 *   then the request is sent again; given any other 400 (a value, a context too long, the older
 *   field refused in favour of this one, a body that isn't JSON), then it isn't.
 * - Given a request with no output limit, then even that refusal is handed on.
 * - Given a second refusal, then the caller sees the second one, whole, and the next request starts
 *   with the default again.
 * - Given the caller stops while the first request is refused, then no second one is sent.
 * - Given a plugin's request, or a Moonshot model, then the same holds.
 *
 * The endpoint is a loopback server that streams Chat Completions; each scenario has its own model
 * id, since what an endpoint takes is remembered as long as the process lives.
 */
import { once } from "node:events";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { AmspRecord, LLMOutcome } from "../src/index.js";
import { GenerativeModel, streamProjectModel, userText } from "../src/index.js";

interface Seen {
  headers: IncomingHttpHeaders;
  body: Record<string, unknown>;
}
type Answer = "stream" | { status: number; body: string };

let server: Server;
let baseUrl: string;
let seen: Seen[] = [];
let answer: (body: Record<string, unknown>) => Answer;

const refusal = (error: Record<string, unknown>): Answer => ({
  status: 400,
  body: JSON.stringify({ error }),
});
const BOTH_SET = refusal({
  code: "InvalidParameter",
  message:
    "The parameter `max_tokens` specified in the request are not valid: max_tokens and " +
    "max_completion_tokens cannot be set at the same time. Request id: 0",
});
/** The gateway: its own `max_tokens` beside ours is refused, ours alone replaces it. */
const gateway = (body: Record<string, unknown>): Answer =>
  "max_completion_tokens" in body ? BOTH_SET : "stream";

beforeAll(async () => {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
      seen.push({ headers: req.headers, body });
      const reply = answer(body);
      if (reply !== "stream") {
        res.writeHead(reply.status, { "content-type": "application/json" });
        res.end(reply.body);
        return;
      }
      res.writeHead(200, { "content-type": "text/event-stream" });
      const choice = (delta: object, finish_reason: string | null) => [
        { index: 0, delta, finish_reason },
      ];
      for (const chunk of [
        { choices: choice({ role: "assistant", content: "Hel" }, null) },
        { choices: choice({ content: "lo" }, null) },
        {
          choices: choice({}, "stop"),
          usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 },
        },
      ]) {
        res.write(`data: ${JSON.stringify({ id: "c", ...chunk })}\n\n`);
      }
      res.end("data: [DONE]\n\n");
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("no address");
  baseUrl = `http://127.0.0.1:${address.port}/v1`;
});

afterAll(async () => {
  server.closeAllConnections();
  server.close();
  await once(server, "close");
});

beforeEach(() => {
  seen = [];
  answer = gateway;
});

const newModel = (modelId: string, over: { clientType?: string; maxTokens?: number } = {}) =>
  new GenerativeModel({
    modelId,
    baseUrl,
    apiKey: "test-key",
    clientType: "openai-chat",
    maxTokens: 500,
    tools: [],
    ...over,
  });

async function turn(model: GenerativeModel, signal?: AbortSignal) {
  const records: AmspRecord[] = [];
  const stream = model.streamGenerate({
    newMessages: [userText("the word max_completion_tokens")],
    ...(signal !== undefined ? { signal } : {}),
  });
  let step = await stream.next();
  while (!step.done) {
    records.push(step.value);
    step = await stream.next();
  }
  const outcome: LLMOutcome = step.value;
  const payloads = records.map((record) => record.payload as unknown as Record<string, unknown>);
  return {
    outcome,
    texts: payloads.filter((p) => p.type === "text").map((p) => p.text),
    usage: payloads.filter((p) => p.type === "token_usage"),
  };
}

/** The limit fields of each request the endpoint got. */
const limits = () =>
  seen.map(({ body }) =>
    Object.fromEntries(Object.entries(body).filter(([name]) => /^max_/.test(name))),
  );
const DEFAULT = { max_completion_tokens: 500 };
const OLDER = { max_tokens: 500 };

describe("an endpoint that refuses max_completion_tokens beside its own max_tokens", () => {
  it("gets the same request once more with max_tokens, and the caller one whole answer", async () => {
    const got = await turn(newModel("gw-first"));
    expect(got.outcome.status).toBe("completed");
    expect(got.texts).toEqual(["Hello"]);
    expect(got.usage).toHaveLength(1);
    expect(got.usage[0]).toMatchObject({ request: { output: 3, total: 10 } });

    expect(limits()).toEqual([DEFAULT, OLDER]);
    const [first, second] = seen as [Seen, Seen];
    const { max_completion_tokens: _limit, ...rest } = first.body;
    expect(second.body).toEqual({ ...rest, max_tokens: 500 });
    const { "content-length": _a, ...sent } = first.headers;
    const { "content-length": _b, ...again } = second.headers;
    expect(again).toEqual(sent);
  });

  it("gets later requests with max_tokens at once, from any client of the same model", async () => {
    const model = newModel("gw-again");
    const first = await turn(model);
    seen = [];
    const second = await turn(model);
    await turn(newModel("gw-again"));
    expect(limits()).toEqual([OLDER, OLDER]);
    expect(second.texts).toEqual(["Hello"]);
    // The refused request left nothing behind: the turn before is there once.
    expect((seen[0]!.body.messages as { role: string }[]).map((m) => m.role)).toEqual([
      "user",
      "assistant",
      "user",
    ]);
    expect(second.usage[0]!.request).toEqual(first.usage[0]!.request);

    seen = [];
    await turn(newModel("gw-other"));
    expect(limits()).toEqual([DEFAULT, OLDER]);
  });

  it("is asked the same way by a plugin's request and by a Moonshot model", async () => {
    const id = { provider: "custom", model_id: "gw-plugin" };
    const entry = { ...id, client_type: "openai-chat", base_url: baseUrl, api_key: "test-key" };
    let status: string | undefined;
    const events = streamProjectModel(
      {
        config: { models: [entry] },
        model: id,
        messages: [{ role: "user", content_items: [{ type: "text.done", text: "go" }] }],
        uniConfig: { max_tokens: 500 },
      },
      (end) => void (status = end.status),
    );
    for await (const _ of events) {
      // drain
    }
    expect(status).toBe("completed");
    expect(limits()).toEqual([DEFAULT, OLDER]);

    seen = [];
    const kimi = await turn(newModel("gw-kimi", { clientType: "moonshot-official" }));
    expect(kimi.texts).toEqual(["Hello"]);
    expect(limits()).toEqual([DEFAULT, OLDER]);
  });

  it("isn't asked again once the caller has stopped", async () => {
    const stop = new AbortController();
    answer = (body) => {
      stop.abort();
      return gateway(body);
    };
    const { outcome } = await turn(newModel("gw-stopped"), stop.signal);
    expect(outcome.status).toBe("aborted");
    expect(limits()).toEqual([DEFAULT]);
  });

  it("isn't asked again for a request that carries no limit", async () => {
    answer = () => BOTH_SET;
    const { outcome } = await turn(newModel("gw-unlimited", { maxTokens: -1 }));
    expect(outcome).toMatchObject({ status: "fatal", errorCode: "rejected" });
    expect(limits()).toEqual([{}]);
  });

  it("shows the second refusal whole, and gets the default first the next time", async () => {
    const reason = "This model's maximum context length is 100 tokens. Shorten the messages.";
    answer = (body) =>
      "max_completion_tokens" in body ? BOTH_SET : refusal({ message: reason, code: "too_long" });
    const model = newModel("gw-twice");
    const { outcome } = await turn(model);
    expect(outcome).toMatchObject({ status: "fatal", errorCode: "rejected" });
    expect(outcome.errorMessage).toContain(reason);
    expect(outcome.errorMessage).not.toContain("same time");
    await turn(model);
    expect(limits()).toEqual([DEFAULT, OLDER, DEFAULT, OLDER]);
  });
});

describe("an endpoint that takes max_completion_tokens", () => {
  it("gets exactly one request, with that field", async () => {
    answer = () => "stream";
    const got = await turn(newModel("plain"));
    expect(got.texts).toEqual(["Hello"]);
    expect(limits()).toEqual([DEFAULT]);
  });
});

describe("which 400 is about the field", () => {
  const name = "max_completion_tokens";
  it.each<[string, Answer]>([
    ["a code and param", refusal({ message: "Bad.", param: name, code: "unsupported_parameter" })],
    [
      "OpenAI's wording",
      refusal({
        message: `Unsupported parameter: '${name}' is not supported with this model. Use 'max_tokens' instead.`,
        param: null,
      }),
    ],
    [
      "both set, in OpenAI's wording",
      refusal({
        message: `Setting 'max_tokens' and '${name}' at the same time is not supported.`,
        param: "max_tokens",
        code: "invalid_parameter_combination",
      }),
    ],
    [
      "an unrecognized argument",
      refusal({ message: `Unrecognized request argument supplied: ${name}` }),
    ],
    ["an unsupported one, name first", refusal({ message: `\`${name}\` is not supported` })],
    [
      "a refused extra input",
      { status: 400, body: JSON.stringify({ detail: `${name}: Extra inputs are not permitted` }) },
    ],
    [
      "an error that is a string",
      { status: 400, body: JSON.stringify({ error: `Unknown field ${name}` }) },
    ],
    ["a contraction", refusal({ message: `This model doesn't support the parameter ${name}` })],
    ["plain text", { status: 400, body: `This server does not support ${name}` }],
    ["the older field asked for", refusal({ message: `Please use max_tokens instead of ${name}` })],
  ])("%s: sent again with max_tokens", async (wording, reply) => {
    answer = (body) => (name in body ? reply : "stream");
    const got = await turn(newModel(`refuses ${wording}`));
    expect(got.texts).toEqual(["Hello"]);
    expect(limits()).toEqual([DEFAULT, OLDER]);
  });

  it.each<[string, Answer]>([
    [
      "the older field refused in favour of this one",
      refusal({
        message: `Unsupported parameter: 'max_tokens' is not supported with this model. Use '${name}' instead.`,
        param: "max_tokens",
        code: "unsupported_parameter",
      }),
    ],
    [
      "the same without a param or a full stop",
      refusal({ message: `max_tokens is unsupported, use ${name} instead` }),
    ],
    [
      "a value too large",
      refusal({
        message: `Invalid '${name}': integer above maximum value. Expected a value <= 100.`,
        param: name,
        code: "integer_above_max_value",
      }),
    ],
    [
      "a value over the model's limit",
      refusal({ message: `${name} is not allowed to exceed 100.`, param: name, code: null }),
    ],
    [
      "a limit on both fields' values",
      refusal({ message: `max_tokens and ${name} must be at least 1` }),
    ],
    [
      "another parameter",
      refusal({
        message: `Unknown parameter: 'top_k'. ${name} is not supported either.`,
        param: "top_k",
        code: "unknown_parameter",
      }),
    ],
    ["a context too long", refusal({ message: "The context is too long.", code: "too_long" })],
    ["a body that isn't JSON", { status: 400, body: "<html>Bad Request</html>" }],
    ["an empty body", { status: 400, body: "" }],
    [
      "another status with the same words",
      {
        status: 403,
        body: JSON.stringify({ error: { message: `Unknown parameter: '${name}'.` } }),
      },
    ],
  ])("%s: handed on, not sent again", async (wording, reply) => {
    answer = () => reply;
    const { outcome } = await turn(newModel(`keeps ${wording}`));
    expect(outcome.status).toBe("fatal");
    expect(limits()).toEqual([DEFAULT]);
  });
});
