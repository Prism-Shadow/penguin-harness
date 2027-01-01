/**
 * MCP servers over HTTP that refuse or forget.
 *
 * - Given a server that no longer knows the session (404), the call is sent once more over a new
 *   one. Given any other failure of a call, it is not sent again.
 * - Given a server that says so with a 400 instead, the call fails and the next one opens a new
 *   session. A 400 about something else, a tool's `session_name` included, changes nothing.
 * - Given two calls on their way when the server forgot the session, both are sent once more;
 *   a call that is still running then keeps its connection until it has its answer.
 * - Given a server that keeps forgetting the session, only the newest connection stays open.
 * - Given a server that never confirms the subscription to its list changes, its tools are there.
 * - Given a server that never answers, or answers the first question late and then no more, the
 *   connect ends at its limit. Given one being connected, closing ends the request on its way.
 * - Given a 401 and an entry without a credential of its own, the server is reported as waiting
 *   for a sign-in; an entry with an `Authorization` header failed to connect.
 * - Given the older transport's stream breaking, the next call opens a new one.
 * - Given a result that asks for input, the call fails and says why.
 */
import type { ServerResponse } from "node:http";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { McpToolProvider } from "../src/environment/mcp/index.js";
import { ScriptedMcp, refuse } from "./helpers/scripted-mcp.js";

describe("MCP servers over HTTP that refuse or forget", () => {
  const server = new ScriptedMcp();
  let provider: McpToolProvider;

  beforeAll(() => server.listen());
  beforeEach(() => {
    server.reset();
  });
  afterEach(() => provider?.close());
  afterAll(() => server.close());

  function open(config: Record<string, unknown> = {}): void {
    provider = new McpToolProvider([{ name: "web", config: { url: server.url, ...config } }], {
      warn: () => {},
    });
  }
  /** The text of a call's result, or the message it failed with. */
  async function call(tool = "act"): Promise<string> {
    const wrapper = (await provider.resolveTool(`mcp__web__${tool}`))!;
    try {
      const run = wrapper.execute({}, { workspaceDir: "", toolCallId: "c1" });
      let text = "";
      for (let step = await run.next(); !step.done; step = await run.next()) {
        text += (step.value.payload as { output?: string }).output ?? "";
      }
      return text;
    } catch (err) {
      return `failed: ${(err as Error).message}`;
    }
  }
  const nthCall = (n: number, answer: ReturnType<typeof refuse>) => {
    server.answer = ({ method }) =>
      method === "tools/call" && server.count(method) === n ? answer : undefined;
  };

  const answerCall = (res: ServerResponse, id: unknown, text: string) =>
    void res
      .writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text }] } }));

  it("sends a call once more over a new session when the server forgot the old one", async () => {
    open();
    nthCall(1, refuse(404));
    expect(await call()).toBe("acted");
    expect(server.count("tools/call")).toBe(2);
    expect(server.count("initialize")).toBe(2);
    const sessions = server.seen
      .filter(({ method }) => method === "tools/call")
      .map(({ headers }) => headers["mcp-session-id"]);
    expect(new Set(sessions).size).toBe(2);
  });

  it("opens a new session for the call after one refused for its session by a 400", async () => {
    open();
    nthCall(1, refuse(400, {}, "Bad Request: No valid session ID provided"));
    expect(await call()).toMatch(/^failed: .*No valid session ID/);
    expect(server.count("tools/call")).toBe(1);
    expect(await call()).toBe("acted");
    expect(server.count("initialize")).toBe(2);
  });

  it("keeps the session after a 400 that is about something else", async () => {
    open();
    nthCall(1, refuse(400, {}, "invalid argument: session_name is required"));
    expect(await call()).toMatch(/^failed: .*session_name/);
    expect(await call()).toBe("acted");
    expect(server.count("initialize")).toBe(1);
  });

  it("sends every call once more that met the forgotten session, and lets a running one finish", async () => {
    open();
    await provider.listTools();
    let running: (() => void) | undefined;
    server.answer = ({ method }) => {
      if (method !== "tools/call" || server.count("initialize") > 1) return undefined;
      const calls = server.count(method);
      if (calls === 1) return (res, id) => (running = () => answerCall(res, id, "slow"));
      // The second refusal arrives when the first has long led to a new session.
      if (calls === 2) return refuse(404);
      return (res) => (late = () => refuse(404)(res));
    };
    let late: (() => void) | undefined;
    const slow = call();
    await vi.waitFor(() => expect(running).toBeDefined());
    const first = call();
    const second = call();
    expect(await first).toBe("acted");
    await vi.waitFor(() => expect(late).toBeDefined());
    late!();
    expect(await second).toBe("acted");
    running!();
    expect(await slow).toBe("slow");
    expect(server.count("initialize")).toBe(2);
  });

  it.each([
    ["the server failed", refuse(500)],
    ["the connection was cut", (res: { destroy(): void }) => res.destroy()],
  ])("doesn't send a call again when %s", async (_case, answer) => {
    open();
    nthCall(1, answer as ReturnType<typeof refuse>);
    expect(await call()).toMatch(/^failed/);
    expect(server.count("tools/call")).toBe(1);
  });

  it("closes the connection of a forgotten session", async () => {
    open();
    server.answer = ({ method }) =>
      method === "tools/call" && server.count(method) % 2 === 1 ? refuse(404) : undefined;
    for (let session = 1; session <= 5; session += 1) {
      expect(await call()).toBe("acted");
      await vi.waitFor(() => expect(server.streams.size).toBe(1));
    }
    expect(server.count("initialize")).toBe(6);
  });

  it("reports a 401 as a sign-in to do, unless the entry has a credential of its own", async () => {
    server.answer = () => refuse(401);
    open();
    expect(await provider.listTools()).toEqual([]);
    expect(provider.connectResults()).toMatchObject([{ error_code: "mcp_sign_in_required" }]);
    await provider.close();

    open({ headers: { authorization: "Bearer mine" } });
    await provider.listTools();
    expect(provider.connectResults()).toMatchObject([{ error_code: "connect_failed" }]);
  });

  it.each([
    ["never answers", () => {}],
    ["answers late, then never", (res) => void setTimeout(() => refuse(400)(res), 300)],
  ] as [string, ReturnType<typeof refuse>][])(
    "ends the connect at its limit when the server %s",
    async (_how, first) => {
      server.answer = ({ method }) => (method === "server/discover" ? first : () => {});
      open({ connectTimeoutMs: 500 });
      expect(await provider.listTools()).toEqual([]);
      expect(provider.connectResults()).toMatchObject([
        { error_message: "timed out after 500 ms" },
      ]);
    },
  );

  it("ends the request of a connect that is on its way when it closes", async () => {
    const gone = vi.fn();
    server.answer = () => (res) => void res.on("close", gone);
    open();
    void provider.listTools().catch(() => {});
    await vi.waitFor(() => expect(server.count("server/discover")).toBe(1));
    await provider.close();
    await vi.waitFor(() => expect(gone).toHaveBeenCalled());
  });

  it("opens the older transport's stream again for the call after it broke", async () => {
    open({ transport: "sse", url: server.url.replace("/mcp", "/sse") });
    expect(await call()).toBe("acted");
    server.breakStream();
    await vi.waitFor(() => expect(provider.pendingServerNames()).toEqual(["web"]));
    expect(await call()).toBe("acted");
    expect(server.count("initialize")).toBe(2);
  });

  /** Answers as a server that speaks only revision 2026-07-28; `last` is for what comes after the tool list. */
  const modern = (last: Record<string, unknown> | ((res: ServerResponse) => void)) => {
    server.answer = ({ method }) => {
      if (method === "initialize") return refuse(400);
      if (method === "server/discover") {
        return {
          resultType: "complete",
          supportedVersions: ["2026-07-28"],
          capabilities: { tools: { listChanged: true } },
          ttlMs: 0,
          cacheScope: "private",
        };
      }
      if (method === "tools/list") {
        return { resultType: "complete", tools: server.tools, ttlMs: 0, cacheScope: "private" };
      }
      return last;
    };
  };

  it("lists the tools of a server that never confirms the subscription to its list changes", async () => {
    modern(() => {});
    open();
    expect((await provider.listTools()).map((tool) => tool.name)).toEqual(["mcp__web__act"]);
  });

  it("says why a call fails whose result asks for input", async () => {
    modern({ resultType: "input_required", requestState: "s" });
    open();
    expect(await call()).toMatch(/asks for input/);
    expect(server.count("tools/call")).toBe(1);
  });
});
