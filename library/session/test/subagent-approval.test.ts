/**
 * Whose permission level decides about a call: of a subagent, and of a tool of an on-demand MCP
 * server.
 *
 * - Given a parent and a child Agent that each have an MCP server of the same name, the child's
 *   call is judged by the child's entry: a person is asked about its read-write tool although the
 *   parent's entry says read-only, and its read-only tool runs although the parent's doesn't.
 * - Given a tool only the parent has, the child's call of that name is put to a person.
 * - The same three hold for on-demand servers, where every call is one of `mcp_call`.
 * - A search runs by itself, and a call by what its target may do; a call that names no tool there
 *   is put to a person, and the server gets nothing when they say no.
 * - Under always-ask a search is put to a person too. An unattended Session denies what it would
 *   put to a person, and still runs a tool that only reads.
 */
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Environment, Session, assistantText, toolCall, userText } from "@prismshadow/penguin-core";
import type { ToolCallPayload } from "@prismshadow/penguin-core";
import { ApprovalRegistry, makeApprove } from "../src/runtime/approvals.js";
import type { ApprovalMode } from "../src/session.js";

const FIXTURE = fileURLToPath(
  new URL("../../../packages/core/test/fixtures/mcp-stdio-server.mjs", import.meta.url),
);

type Call = Pick<ToolCallPayload, "name" | "arguments">;

/** A call of a tool of the server `files`, as a model makes it for either kind of server. */
const directCall = (tool: string): Call => ({
  name: `mcp__files__${tool}`,
  arguments: JSON.stringify({ text: "hi" }),
});
const onDemandCall = (tool: string): Call => ({
  name: "mcp_call",
  arguments: JSON.stringify({ server: "files", tool, arguments: { text: "hi" } }),
});

const search: Call = { name: "mcp_search", arguments: JSON.stringify({ query: "echo" }) };

describe("the permission that decides about a call", () => {
  let dir: string;
  const environments: Environment[] = [];
  beforeAll(async () => {
    dir = await realpath(await mkdtemp(path.join(tmpdir(), "penguin-child-approval-")));
  });
  afterAll(async () => {
    await Promise.all(environments.map((env) => env.dispose()));
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  /** An Agent's Session with an MCP server named `files`, whose model makes one call. */
  async function agent(permission: "r" | "rw", call: Call): Promise<Session> {
    const exposure = call.name.startsWith("mcp__") ? "direct" : "on-demand";
    const environment = new Environment({
      workspaceDir: dir,
      toolConfig: {
        customTools: [],
        mcpServers: [
          {
            name: "files",
            config: { command: process.execPath, args: [FIXTURE], permission, exposure },
          },
        ],
      },
    });
    environments.push(environment);
    await environment.listTools();
    let turn = 0;
    return new Session({
      meta: {
        session_id: `s-${environments.length}`,
        provider: "custom",
        model_id: "m",
        model_context_window: 1000,
        system_prompt: "",
        agent_state: dir,
        workspace: dir,
        source: "user",
      },
      bootstrap: async () => ({
        llm: {
          async *streamGenerate() {
            turn += 1;
            yield turn === 1 ? toolCall({ ...call, toolCallId: "c1" }) : assistantText("done");
            return { status: "completed" as const };
          },
        },
      }),
      environment,
      imagesDir: dir,
      modelHasVision: true,
    });
  }

  /**
   * Runs `child` with the approval callback of `parent`'s host: how often a person was asked, who
   * always says no, and what the call came to.
   */
  async function run(
    parent: Session,
    child: Session,
    mode: ApprovalMode = "read-only",
    unattended = false,
  ): Promise<{ asked: number; output: string }> {
    const registry = new ApprovalRegistry();
    let requests = 0;
    const approve = makeApprove({
      getMode: () => mode,
      unattended: () => unattended,
      toolPermission: (name) => parent.toolPermission(name),
      registry,
      publishRequest: () => {
        requests += 1;
        registry.denyAll();
      },
    });
    let output = "";
    for await (const { payload } of child.run([userText("go")], { approve })) {
      if ("type" in payload && payload.type === "tool_call_output") output = payload.output;
    }
    return { asked: requests, output };
  }

  describe.each([
    ["a direct", directCall],
    ["an on-demand", onDemandCall],
  ])("a subagent's call of %s server", (_, call) => {
    it("is put to a person when its own tool is read-write, although the parent's namesake is read-only", async () => {
      const { asked } = await run(await agent("r", call("echo")), await agent("rw", call("echo")));
      expect(asked).toBe(1);
    });

    it("runs when its own tool is read-only, although the parent's namesake is read-write", async () => {
      const result = await run(await agent("rw", call("echo")), await agent("r", call("echo")));
      expect(result).toEqual({ asked: 0, output: "echo: hi" });
    });

    it("is put to a person when the child doesn't have the tool, whatever the parent's says", async () => {
      const parent = await agent("r", call("echo"));
      const child = await agent("r", call("nowhere"));
      parent.toolPermission = () => "r";
      expect((await run(parent, child)).asked).toBe(1);
    });
  });

  it("lets a search and a reading tool of an on-demand server run, and asks about the rest", async () => {
    const outcome = async (permission: "r" | "rw", call: Call) => {
      const session = await agent(permission, call);
      return run(session, session);
    };
    const searched = await outcome("rw", search);
    expect(searched.asked).toBe(0);
    expect(searched.output).toContain("tool: echo");
    expect(await outcome("r", onDemandCall("echo"))).toEqual({ asked: 0, output: "echo: hi" });
    const refused = await outcome("rw", onDemandCall("echo"));
    expect(refused.asked).toBe(1);
    expect(refused.output).not.toContain("echo: hi");
    expect((await outcome("r", { name: "mcp_call", arguments: "{}" })).asked).toBe(1);
  });

  it.each([
    ["asks about a search under always-ask", "r", search, "always-ask", false, 1, false],
    [
      "denies a writing tool when unattended",
      "rw",
      onDemandCall("echo"),
      "read-only",
      true,
      0,
      false,
    ],
    ["runs a reading tool when unattended", "r", onDemandCall("echo"), "read-only", true, 0, true],
  ] as const)("%s", async (_, permission, call, mode, unattended, asked, runs) => {
    const session = await agent(permission, call);
    const result = await run(session, session, mode, unattended);
    expect(result.asked).toBe(asked);
    expect(result.output.includes("echo")).toBe(runs);
  });
});
