/**
 * MCP servers over HTTP that refuse, forget or overdo it.
 *
 * - Given a server that no longer knows the session (404), the call is sent once more over a new
 *   one. Given any other failure of a call, it is not sent again.
 * - Given a server that says so with a 400 instead, which could mean anything, the call fails
 *   and the next one opens a new session.
 * - Given a passing failure of `tools/list`, the list is asked for once more.
 * - Given a 401 and an entry without a credential of its own, the server is reported as waiting
 *   for a sign-in, with what it said about it; an entry with an `Authorization` header failed to
 *   connect.
 * - Given a host that holds credentials, its token goes with every request, a 401 asks it for a
 *   new one and the request is sent once more, and no answer shows either token.
 * - Given a call that needs a wider scope, that call fails and says so, and the server stays.
 * - Given an answer over the size limit, the call fails and the next one is served; a long event
 *   stream of small messages is no such answer.
 * - Given the older transport's stream breaking, the next call opens a new one.
 * - Given a request to another origin, the entry's headers stay behind.
 * - Given a result that asks for input, the call fails and says why.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { McpToolProvider, SIGN_IN_REQUIRED } from "../src/environment/mcp/index.js";
import type { McpAuthChallenge, McpServerAuth } from "../src/environment/mcp/index.js";
import { serverFetch } from "../src/environment/mcp/http-fetch.js";
import { ScriptedMcp, refuse } from "./helpers/scripted-mcp.js";

describe("MCP servers over HTTP that refuse, forget or overdo it", () => {
  const server = new ScriptedMcp();
  let provider: McpToolProvider;
  const warn = vi.fn();

  beforeAll(() => server.listen());
  beforeEach(() => {
    server.reset();
    warn.mockClear();
  });
  afterEach(() => provider?.close());
  afterAll(() => server.close());

  function open(
    config: Record<string, unknown> = {},
    options: ConstructorParameters<typeof McpToolProvider>[1] = {},
  ): McpToolProvider {
    provider = new McpToolProvider([{ name: "web", config: { url: server.url, ...config } }], {
      warn,
      ...options,
    });
    return provider;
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

  it.each([
    ["the server failed", refuse(500)],
    ["the connection was cut", (res: { destroy(): void }) => res.destroy()],
  ])("doesn't send a call again when %s", async (_case, answer) => {
    open();
    nthCall(1, answer as ReturnType<typeof refuse>);
    expect(await call()).toMatch(/^failed/);
    expect(server.count("tools/call")).toBe(1);
  });

  it("asks for the tool list once more after an answer that may pass", async () => {
    open();
    server.answer = ({ method }) =>
      method === "tools/list" && server.count(method) === 1 ? refuse(503) : undefined;
    expect((await provider.listTools()).map((tool) => tool.name)).toEqual(["mcp__web__act"]);
  });

  it("reports a 401 as a sign-in to do, unless the entry has a credential of its own", async () => {
    const metadata = `${server.url}/.well-known/oauth-protected-resource`;
    server.answer = () =>
      refuse(401, {
        "www-authenticate": `Bearer resource_metadata="${metadata}", scope="read"`,
      });
    open();
    expect(await provider.listTools()).toEqual([]);
    expect(provider.connectResults()).toMatchObject([{ error_code: "mcp_sign_in_required" }]);
    expect(provider.server("web")!.challenge).toEqual({
      status: 401,
      resourceMetadataUrl: metadata,
      scope: "read",
    });
    await provider.close();

    open({ headers: { authorization: "Bearer mine" } });
    await provider.listTools();
    expect(provider.connectResults()).toMatchObject([{ error_code: "connect_failed" }]);
  });

  describe("with a host that holds credentials", () => {
    const old = "token-before-refresh";
    const fresh = "token-after-refresh";
    /** Accepts only the fresh token and repeats what it was sent. */
    const onlyFresh: ScriptedMcp["answer"] = ({ method, headers }) => {
      if (headers.authorization !== `Bearer ${fresh}`) return refuse(401);
      if (method !== "tools/call") return undefined;
      return { content: [{ type: "text", text: `you sent ${headers.authorization}, not ${old}` }] };
    };
    function credentials(onUnauthorized: () => void): McpServerAuth & { current: string } {
      return {
        current: old,
        async token() {
          return this.current;
        },
        async onUnauthorized() {
          onUnauthorized();
          this.current = fresh;
        },
      };
    }

    it("sends its token, asks for another after a 401, and shows neither", async () => {
      const refused = vi.fn();
      const resolve = vi.fn((_server: { name: string; url: string }) => credentials(refused));
      server.answer = onlyFresh;
      open({ oauth: {} }, { auth: resolve });
      expect(await call()).toBe("you sent Bearer [access token], not [access token]");
      expect(refused).toHaveBeenCalledTimes(1);
      expect(resolve.mock.calls).toEqual([[{ name: "web", url: server.url }]]);
      expect(provider.server("web")!.challenge).toBeNull();
    });

    it("isn't asked for an entry with an Authorization header", async () => {
      const resolve = vi.fn(() => null);
      open({ headers: { Authorization: "Bearer mine" } }, { auth: resolve });
      expect(await call()).toBe("acted");
      expect(resolve).not.toHaveBeenCalled();
    });

    it.each([
      [SIGN_IN_REQUIRED, "mcp_sign_in_required"],
      [undefined, "connect_failed"],
    ])("reports a refusal without another token by its code (%s)", async (code, reported) => {
      server.answer = onlyFresh;
      const auth = credentials(() => {
        throw Object.assign(new Error("no new token"), code !== undefined ? { code } : {});
      });
      open({}, { auth: () => auth });
      await provider.listTools();
      expect(provider.connectResults()).toMatchObject([
        { error_code: reported, error_message: expect.stringContaining("no new token") as string },
      ]);
    });

    it("connects anew at the next context when the credential is another one", async () => {
      let identity = "first";
      open({}, { auth: () => ({ ...credentials(() => {}), identity, token: async () => old }) });
      await provider.listTools();
      const entry = [{ name: "web", config: { url: server.url } }];
      provider.reconfigure(entry);
      expect(provider.pendingServerNames()).toEqual([]);
      identity = "second";
      provider.reconfigure(entry);
      expect(provider.pendingServerNames()).toEqual(["web"]);
    });

    it("fails a call that needs a wider scope, tells the host, and keeps the server", async () => {
      const onInsufficientScope = vi.fn((_challenge: McpAuthChallenge) => {});
      open({}, { auth: () => ({ ...credentials(() => {}), onInsufficientScope }) });
      nthCall(
        1,
        refuse(403, { "www-authenticate": 'Bearer error="insufficient_scope", scope="write"' }),
      );
      expect(await call()).toMatch(/lacks a permission it needs \(write\)/);
      expect(onInsufficientScope.mock.calls[0]![0]).toMatchObject({ status: 403, scope: "write" });
      expect(await call()).toBe("acted");
      expect(server.count("initialize")).toBe(1);
    });
  });

  it("fails a call whose answer is over the size limit and serves the next one", async () => {
    open();
    nthCall(1, (res) => {
      res.writeHead(200, { "content-type": "application/json" });
      for (let sent = 0; sent < 17; sent += 1) res.write(Buffer.alloc(1024 * 1024, 32));
      res.end();
    });
    expect(await call()).toMatch(/^failed: .*over 16 MiB|^failed: .*16 MiB/);
    expect(await call()).toBe("acted");
  });

  it("reads an event stream of any length as long as each message is within the limit", async () => {
    open();
    server.answer = ({ method }) => {
      if (method !== "tools/call") return undefined;
      return (res, id) => {
        res.writeHead(200, { "content-type": "text/event-stream" });
        const comment = `: ${"x".repeat(1024 * 1024)}\r\n\r\n`;
        for (let sent = 0; sent < 17; sent += 1) res.write(comment);
        const result = { content: [{ type: "text", text: "at last" }] };
        res.end(`data: ${JSON.stringify({ jsonrpc: "2.0", id, result })}\n\n`);
      };
    };
    expect(await call()).toBe("at last");
  });

  it("opens the older transport's stream again for the call after it broke", async () => {
    open({ transport: "sse", url: server.url.replace("/mcp", "/sse") });
    expect(await call()).toBe("acted");
    server.breakStream();
    await vi.waitFor(() => expect(provider.server("web")!.connected).toBe(false));
    expect(await call()).toBe("acted");
    expect(server.count("initialize")).toBe(2);
  });

  it("sends the entry's headers to the server's own origin only", async () => {
    const seen: (string | undefined)[] = [];
    const other = createServer((req, res) => {
      seen.push(req.headers["x-key"] as string | undefined);
      res.end();
    });
    await new Promise<void>((resolve) => other.listen(0, "127.0.0.1", resolve));
    const address = `http://127.0.0.1:${(other.address() as AddressInfo).port}`;
    try {
      const fetchAs = (url: string) => serverFetch({ url, headers: { "x-key": "secret" } });
      await fetchAs(`${address}/mcp`)(`${address}/message`);
      await fetchAs(server.url)(`${address}/token`);
      expect(seen).toEqual(["secret", undefined]);
    } finally {
      other.close();
    }
  });

  it("says why a call fails whose result asks for input", async () => {
    server.answer = ({ method }) => {
      if (method === "initialize") return refuse(400);
      if (method === "server/discover") {
        return {
          resultType: "complete",
          supportedVersions: ["2026-07-28"],
          capabilities: { tools: {} },
          ttlMs: 0,
          cacheScope: "private",
        };
      }
      if (method === "tools/list") {
        return { resultType: "complete", tools: server.tools, ttlMs: 0, cacheScope: "private" };
      }
      return { resultType: "input_required", requestState: "s" };
    };
    open();
    expect(await call()).toMatch(/asks for input/);
    expect(server.count("tools/call")).toBe(1);
  });
});
