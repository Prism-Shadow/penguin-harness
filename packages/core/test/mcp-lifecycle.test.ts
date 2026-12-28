/**
 * MCP servers over the life of a Session, as the model and the user meet them.
 *
 * - Given a server that dies in the middle of a call, that call fails and is not sent again; the
 *   next call starts the server anew and is answered, and the tool list stays as it was.
 * - Given a server that died between two contexts, the next context reports it as pending and
 *   connects it again.
 * - Given an entry whose permission, limits or description changed, the next context keeps the
 *   process and applies the new values.
 * - Given a server that announces another tool list, the running context keeps the list it was
 *   given and the next one takes the new list, without a new process.
 * - Given two callers waiting for one server, it is started once, and one giving up leaves the
 *   other its connection.
 * - Given a connect phase that is cancelled, somebody else waiting for the same server gets it.
 * - Given a provider that was closed, servers configured later are never started.
 * - Given several calls after a server died, they share one new process.
 * - Given a result that repeats a vault value — in text, an embedded resource, a link, the
 *   structured content or a tool error — the model reads its `${KEY}` reference instead.
 * - Given a server that speaks only protocol revision 2026-07-28, over stdio or HTTP, its tools
 *   are listed and called.
 * - Given a result that breaks the tool's output schema, or leaves out the structured content the
 *   schema promises, the model reads the result with a warning.
 * - Given a tool that asks for input during the call, the call fails and says why.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, realpath } from "node:fs/promises";
import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer, createMcpHandler } from "@modelcontextprotocol/server";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { toolCall } from "@prismshadow/amsp/records";
import { z } from "zod";
import { McpToolProvider } from "../src/environment/mcp/index.js";
import { Environment } from "../src/environment/index.js";
import type { MCPServerConfig } from "../src/interfaces/index.js";
import { rmEventually } from "./rm-eventually.js";

const ODD = fileURLToPath(new URL("./fixtures/mcp-odd-server.mjs", import.meta.url));

interface Final {
  status?: string;
  output?: string;
}

describe("MCP servers over the life of a Session", () => {
  let dir: string;
  let env: Environment | undefined;
  let provider: McpToolProvider | undefined;
  let logs = 0;
  let log: string;

  beforeAll(async () => {
    dir = await realpath(await mkdtemp(path.join(tmpdir(), "penguin-mcp-life-")));
  });
  beforeEach(() => {
    vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    log = path.join(dir, `log-${(logs += 1)}`);
  });
  afterEach(async () => {
    await env?.dispose();
    env = undefined;
    await provider?.close();
    provider = undefined;
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    await rmEventually(dir);
  }, 30_000);

  /** An entry of the odd server; `extra` lies over its config. */
  function odd(extra: Record<string, unknown> = {}, vars: Record<string, string> = {}) {
    return {
      name: "odd",
      config: { command: process.execPath, args: [ODD], env: { ODD_LOG: log, ...vars }, ...extra },
    };
  }
  function open(servers: MCPServerConfig[], vault: Record<string, string> = {}): Environment {
    env = new Environment({
      workspaceDir: dir,
      toolConfig: { customTools: [], mcpServers: servers },
      vault,
    });
    return env;
  }
  async function call(name: string, args: Record<string, unknown> = {}): Promise<Final> {
    const request = toolCall({ name, arguments: JSON.stringify(args), toolCallId: "c1" });
    let last: unknown;
    for await (const record of env!.executeTool({ toolCall: request })) last = record.payload;
    return last as Final;
  }
  const logged = async (word: string): Promise<number> =>
    (await readFile(log, "utf8")).split("\n").filter((line) => line.startsWith(word)).length;

  it("fails the call its server dies in, never sends it again, and starts the server anew for the next call", async () => {
    open([odd()]);
    const before = JSON.stringify(await env!.listTools());
    const first = await call("mcp__odd__pid");
    expect((await call("mcp__odd__die")).status).toBe("fatal");
    expect(await logged("call die")).toBe(1);

    const again = await call("mcp__odd__pid");
    expect(again.status).toBe("completed");
    expect(again.output).toMatch(/^\d+$/);
    expect(again.output).not.toBe(first.output);
    expect(JSON.stringify(await env!.listTools())).toBe(before);
  });

  it("connects a server that died again when the next context opens", async () => {
    const servers = [odd()];
    open(servers);
    await env!.listTools();
    await call("mcp__odd__die");
    env!.reconfigure({ toolConfig: { customTools: [], mcpServers: servers }, vault: {} });
    expect(env!.pendingMcpServerNames()).toEqual(["odd"]);
    expect((await env!.listTools()).length).toBeGreaterThan(0);
    expect(env!.mcpConnectResults()).toMatchObject([{ server: "odd", status: "completed" }]);
    expect((await call("mcp__odd__pid")).status).toBe("completed");
  });

  it("keeps the process when only the entry's permission, limits or description change, and applies them", async () => {
    open([odd()]);
    await env!.listTools();
    const first = await call("mcp__odd__pid");
    env!.reconfigure({
      toolConfig: {
        customTools: [],
        mcpServers: [odd({ permission: "r", maxOutputLength: 4, description: "An odd server." })],
      },
      vault: {},
    });
    expect(env!.pendingMcpServerNames()).toEqual([]);
    await env!.listTools();
    expect(env!.toolPermission("mcp__odd__pid")).toBe("r");
    expect((await call("mcp__odd__leak")).output).toContain("[output truncated");
    expect(await logged("start")).toBe(1);
    expect(first.status).toBe("completed");
  });

  it.each([
    ["the initialize handshake", {}],
    ["revision 2026-07-28", { ODD_ERA: "modern" }],
  ])("takes a changed tool list at the next context, over %s", async (_era, vars) => {
    const servers = [odd({}, vars)];
    open(servers);
    const before = JSON.stringify(await env!.listTools());
    // Announced again and again: a server of the new revision only tells who already listens.
    await vi.waitFor(async () => {
      expect((await call("mcp__odd__grow")).status).toBe("completed");
      expect(JSON.stringify(await env!.listTools())).toBe(before);
      env!.reconfigure({ toolConfig: { customTools: [], mcpServers: servers }, vault: {} });
      expect(env!.pendingMcpServerNames()).toEqual([]);
      expect((await env!.listTools())[0]!.name).toBe("mcp__odd__grown");
    });
    // A server of the new revision was first asked for the handshake, by a process of its own.
    expect(await logged("start")).toBe("ODD_ERA" in vars ? 2 : 1);
  });

  it("starts a server once for everybody waiting, and one giving up leaves the others theirs", async () => {
    provider = new McpToolProvider([odd()], { warn: () => {} });
    const server = provider.server("odd")!;
    const impatient = new AbortController();
    const first = server.connect(impatient.signal);
    const second = server.connect();
    impatient.abort(new Error("never mind"));
    await expect(first).rejects.toThrow("never mind");
    await second;
    expect(server.connected).toBe(true);
    expect(await logged("start")).toBe(1);

    // Nobody is left waiting: the attempt ends, and the next one starts over.
    server.disconnect();
    const alone = new AbortController();
    const given = server.connect(alone.signal);
    alone.abort(new Error("never mind"));
    await expect(given).rejects.toThrow("never mind");
    expect(server.connected).toBe(false);
    await server.connect();
    expect(server.tools.length).toBeGreaterThan(0);
  });

  it("leaves a server to whoever else waits for it when the connect phase is cancelled", async () => {
    provider = new McpToolProvider([odd()], { warn: () => {} });
    const elsewhere = provider.server("odd")!.call("pid", {});
    const phase = provider.listTools();
    provider.cancelConnect();
    await expect(phase).rejects.toThrow("cancelled");
    expect((await elsewhere).result.isError).not.toBe(true);
    expect(await provider.listTools()).not.toEqual([]);
    expect(await logged("start")).toBe(1);
  });

  it("starts nothing that is configured after it was closed", async () => {
    provider = new McpToolProvider([], { warn: () => {} });
    await provider.close();
    provider.reconfigure([odd()]);
    expect(await provider.listTools()).toEqual([]);
    expect(provider.pendingServerNames()).toEqual(["odd"]);
  });

  it("starts one process for several calls after a death", async () => {
    open([odd()]);
    await call("mcp__odd__die");
    const pids = await Promise.all([1, 2, 3].map(() => call("mcp__odd__pid")));
    expect(new Set(pids.map(({ output }) => output)).size).toBe(1);
    expect(await logged("start")).toBe(2);
  });

  it.each(["leak", "leak_structured", "leak_error"])(
    "shows the model the reference, not the vault value, in the result of %s",
    async (tool) => {
      open([odd({}, { ODD_SECRET: "${ODD_TOKEN}" })], { ODD_TOKEN: 'sec"ret/value' });
      const final = await call(`mcp__odd__${tool}`);
      expect(final.status).toBe(tool === "leak_error" ? "fatal" : "completed");
      expect(final.output).toContain("${ODD_TOKEN}");
      expect(final.output).not.toMatch(/ret.{0,3}value/);
    },
  );

  it.each(["bad_schema", "no_structured"])(
    "shows the result of %s with a warning although it breaks the output schema",
    async (tool) => {
      open([odd()]);
      const final = await call(`mcp__odd__${tool}`);
      expect(final.status).toBe("completed");
      expect(final.output).toMatch(/^saved as \d/);
      expect(final.output).toMatch(/output schema/);
    },
  );

  describe("a server that speaks only protocol revision 2026-07-28", () => {
    let http: HttpServer;
    let url: string;
    beforeAll(async () => {
      const handler = createMcpHandler(
        () => {
          const server = new McpServer({ name: "modern", version: "1.0.0" });
          server.registerTool(
            "add",
            { description: "Adds.", inputSchema: z.object({ a: z.number(), b: z.number() }) },
            async ({ a, b }) => ({ content: [{ type: "text", text: String(a + b) }] }),
          );
          return server;
        },
        { legacy: "reject" },
      );
      http = createServer(toNodeHandler(handler));
      await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
      url = `http://127.0.0.1:${(http.address() as AddressInfo).port}/mcp`;
    });
    afterAll(async () => {
      http.closeAllConnections();
      await new Promise((resolve) => http.close(resolve));
    });

    it("is listed and called over HTTP", async () => {
      open([{ name: "web", config: { url } }]);
      expect((await env!.listTools()).map((tool) => tool.name)).toEqual(["mcp__web__add"]);
      expect(await call("mcp__web__add", { a: 2, b: 3 })).toMatchObject({
        status: "completed",
        output: "5",
      });
    });

    it("is listed and called over stdio, and a tool that asks for input says so", async () => {
      open([odd({}, { ODD_ERA: "modern" })]);
      expect((await env!.listTools()).map((tool) => tool.name)).toContain("mcp__odd__pid");
      expect((await call("mcp__odd__pid")).status).toBe("completed");
      const asked = await call("mcp__odd__ask");
      expect(asked.status).toBe("fatal");
      expect(asked.output).toMatch(/asks for input/);
    });
  });
});
