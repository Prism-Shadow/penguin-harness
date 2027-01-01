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
 * - Given a connect phase that is cancelled, the next one goes on with the process it started.
 * - Given a provider that was closed, servers configured later are never started.
 * - Given several calls after a server died, they share one new process.
 * - Given a result that repeats a vault value — in text, an embedded resource, a link, the
 *   structured content or a tool error — the model reads its `${KEY}` reference instead.
 * - Given a server that speaks only protocol revision 2026-07-28, its tools are listed and called
 *   over HTTP, a changed list included; over stdio the failure names the revision.
 * - Given a result that breaks the tool's output schema, or leaves out the structured content the
 *   schema promises, the model reads the result.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, realpath } from "node:fs/promises";
import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer, createMcpHandler, type McpHttpHandler } from "@modelcontextprotocol/server";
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

  it("takes a changed tool list at the next context", async () => {
    const servers = [odd()];
    open(servers);
    const before = JSON.stringify(await env!.listTools());
    // The pause is longer than the one the SDK waits for further changes.
    await vi.waitFor(
      async () => {
        expect((await call("mcp__odd__grow")).status).toBe("completed");
        expect(JSON.stringify(await env!.listTools())).toBe(before);
        env!.reconfigure({ toolConfig: { customTools: [], mcpServers: servers }, vault: {} });
        expect(env!.pendingMcpServerNames()).toEqual([]);
        expect((await env!.listTools())[0]!.name).toBe("mcp__odd__grown");
      },
      { interval: 600, timeout: 15_000 },
    );
    expect(await logged("start")).toBe(1);
  });

  it("goes on with the process of a connect phase that was cancelled", async () => {
    provider = new McpToolProvider([odd()], { warn: () => {} });
    const phase = provider.listTools();
    provider.cancelConnect();
    await expect(phase).rejects.toThrow("cancelled");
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
    "shows the result of %s although it breaks the output schema",
    async (tool) => {
      open([odd()]);
      const final = await call(`mcp__odd__${tool}`);
      expect(final.status).toBe("completed");
      expect(final.output).toMatch(/^saved as \d$/);
    },
  );

  describe("a server that speaks only protocol revision 2026-07-28", () => {
    let http: HttpServer;
    let url: string;
    let grown = false;
    let handler: McpHttpHandler;
    beforeAll(async () => {
      handler = createMcpHandler(
        () => {
          const server = new McpServer({ name: "modern", version: "1.0.0" });
          server.registerTool(
            "add",
            { description: "Adds.", inputSchema: z.object({ a: z.number(), b: z.number() }) },
            async ({ a, b }) => ({ content: [{ type: "text", text: String(a + b) }] }),
          );
          if (grown) server.registerTool("grown", {}, () => ({ content: [] }));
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

    it("has its changed tool list taken at the next context", async () => {
      const servers = [{ name: "web", config: { url } }];
      open(servers);
      await env!.listTools();
      grown = true;
      // Announced again: only who already listens is told.
      await vi.waitFor(
        async () => {
          handler.notify.toolsChanged();
          env!.reconfigure({ toolConfig: { customTools: [], mcpServers: servers }, vault: {} });
          expect(env!.pendingMcpServerNames()).toEqual([]);
          const names = (await env!.listTools()).map((tool) => tool.name);
          expect(names).toContain("mcp__web__grown");
        },
        { interval: 600, timeout: 15_000 },
      );
    });

    it("is not connected as a local server, and the failure names the revision", async () => {
      open([odd({}, { ODD_ERA: "modern" })]);
      expect(await env!.listTools()).toEqual([]);
      const [result] = env!.mcpConnectResults()!;
      expect(result!.error_message).toMatch(/speaks only MCP 2026-07-28.* over Streamable HTTP/);
    });
  });
});
