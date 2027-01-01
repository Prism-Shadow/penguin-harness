/**
 * What a host gets to open a terminal in, for a command a person runs where the Agent runs its
 * own (Environment.commandLaunch): started by the host, it finds itself where exec_command's
 * would, except that somebody is there to answer.
 */
import { spawnSync } from "node:child_process";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toolCall } from "@prismshadow/amsp/records";
import { Environment } from "../src/environment/index.js";
import type { SpawnConfiner, ToolConfig } from "../src/interfaces/index.js";

const TOOLS: ToolConfig = {
  customTools: [
    {
      name: "exec_command",
      description: "Run a shell command.",
      parameters: { type: "object", properties: { cmd: { type: "string" } }, required: ["cmd"] },
      permission: "rw",
      maxOutputLength: 64_000,
    },
  ],
  mcpServers: [],
};

/** Says where the command finds itself: its folder, and every variable with its value. */
const SURROUNDINGS = `node -e 'console.log(JSON.stringify({cwd: process.cwd(), env: process.env}))'`;
/** Left out of the comparison: bash's own count, and what differs on purpose. */
const DIFFERS = ["SHLVL", "_", "TERM", "COLORTERM"];

describe.skipIf(process.platform === "win32")("commandLaunch", () => {
  let workspace: string;
  let confiner: SpawnConfiner | null;
  let env: Environment;

  beforeEach(async () => {
    workspace = await realpath(await mkdtemp(path.join(tmpdir(), "launch-")));
    confiner = null;
    env = new Environment({
      workspaceDir: workspace,
      toolConfig: TOOLS,
      vault: { ACCOUNT_DIR: "/vault/account" },
      confineSpawn: () => confiner,
    });
  });
  afterEach(async () => {
    env.dispose();
    await rm(workspace, { recursive: true, force: true });
  });

  async function ofTheAgent(cmd: string): Promise<string> {
    let output = "";
    for await (const msg of env.executeTool({
      toolCall: toolCall({
        name: "exec_command",
        arguments: JSON.stringify({ cmd }),
        toolCallId: "call_1",
      }),
    })) {
      const payload = msg.payload as { type?: string; output?: string };
      if (payload.type === "tool_call_output") output = payload.output ?? "";
    }
    return output.split("\n").find((line) => line.startsWith("{"))!;
  }
  function ofThePerson(cmd: string): string {
    const { argv, cwd, env: vars } = env.commandLaunch(cmd);
    return spawnSync(argv[0]!, argv.slice(1), { cwd, env: vars, encoding: "utf8" }).stdout;
  }

  it("has the folder and variables of the Agent's own commands, and a terminal that answers", async () => {
    const agent = JSON.parse(await ofTheAgent(SURROUNDINGS)) as { env: Record<string, string> };
    const person = JSON.parse(ofThePerson(SURROUNDINGS)) as { env: Record<string, string> };
    expect(person.env.ACCOUNT_DIR).toBe("/vault/account");
    expect(person.env.TERM).not.toBe("dumb");
    expect(person.env.GIT_TERMINAL_PROMPT).toBeUndefined();
    // Every other difference is one the Agent's hardening makes: a prompt or a pager switched off.
    for (const name of DIFFERS) {
      delete agent.env[name];
      delete person.env[name];
    }
    expect(agent).toMatchObject(person);
  });

  it("starts in the sandbox, and not at all when the sandbox cannot be kept", () => {
    confiner = (argv) => ({ argv: ["env", "BOXED=1", ...argv] });
    expect(ofThePerson('echo "$BOXED"').trim()).toBe("1");
    confiner = () => {
      throw new Error("no sandbox here");
    };
    expect(() => env.commandLaunch("echo out")).toThrow("no sandbox here");
  });
});
