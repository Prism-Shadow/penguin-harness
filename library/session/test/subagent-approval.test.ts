/**
 * Whose permission level decides about a subagent's call, under the read-only approval mode.
 *
 * - Given a parent and a child Agent that each have an MCP server of the same name, the child's
 *   call is judged by the child's entry: a person is asked about its read-write tool although the
 *   parent's entry says read-only, and its read-only tool runs although the parent's doesn't.
 * - Given a tool only the parent has, the child's call of that name is put to a person.
 */
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Environment, Session, assistantText, toolCall, userText } from "@prismshadow/penguin-core";
import { ApprovalRegistry, makeApprove } from "../src/runtime/approvals.js";

const FIXTURE = fileURLToPath(
  new URL("../../../packages/core/test/fixtures/mcp-stdio-server.mjs", import.meta.url),
);

describe("a subagent's call under the read-only approval mode", () => {
  let dir: string;
  const environments: Environment[] = [];
  beforeAll(async () => {
    dir = await realpath(await mkdtemp(path.join(tmpdir(), "penguin-child-approval-")));
  });
  afterAll(async () => {
    await Promise.all(environments.map((env) => env.dispose()));
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  /** An Agent's Session with an MCP server named `files`, whose model makes one call of `tool`. */
  async function agent(permission: "r" | "rw", tool = "echo"): Promise<Session> {
    const environment = new Environment({
      workspaceDir: dir,
      toolConfig: {
        customTools: [],
        mcpServers: [
          { name: "files", config: { command: process.execPath, args: [FIXTURE], permission } },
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
            yield turn === 1
              ? toolCall({
                  name: `mcp__files__${tool}`,
                  arguments: JSON.stringify({ text: "hi" }),
                  toolCallId: "c1",
                })
              : assistantText("done");
            return { status: "completed" as const };
          },
        },
      }),
      environment,
      imagesDir: dir,
      modelHasVision: true,
    });
  }

  /** Runs `child` with the approval callback of `parent`'s host; answers how often a person was asked. */
  async function asked(parent: Session, child: Session): Promise<number> {
    const registry = new ApprovalRegistry();
    let requests = 0;
    const approve = makeApprove({
      getMode: () => "read-only",
      toolPermission: (name) => parent.toolPermission(name),
      registry,
      publishRequest: () => {
        requests += 1;
        registry.denyAll();
      },
    });
    for await (const _ of child.run([userText("go")], { approve })) {
      // Runs to its end.
    }
    return requests;
  }

  it("asks a person about the child's read-write tool although the parent's namesake is read-only", async () => {
    expect(await asked(await agent("r"), await agent("rw"))).toBe(1);
  });

  it("runs the child's read-only tool although the parent's namesake is read-write", async () => {
    expect(await asked(await agent("rw"), await agent("r"))).toBe(0);
  });

  it("asks about a tool the child doesn't have, whatever the parent's says", async () => {
    const parent = await agent("r");
    const child = await agent("r", "nowhere");
    parent.toolPermission = () => "r";
    expect(await asked(parent, child)).toBe(1);
  });
});
