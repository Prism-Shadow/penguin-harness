/** The directory a command starts in, when its disk does not answer. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { toolCall } from "@prismshadow/amsp/records";
import type { ToolStatus } from "@prismshadow/amsp/records";
import { Environment } from "../src/environment/index.js";

/**
 * While `until` is set, a look at `directory` does not come back. It holds a file thread, of which
 * Node has four, so with four such looks no other comes back either.
 */
const lost = vi.hoisted(() => ({
  directory: "",
  until: null as Promise<void> | null,
  threads: 0,
  reached: (): void => undefined,
}));
vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof import("node:fs/promises")>();
  const stat = async (target: string): ReturnType<typeof real.stat> => {
    if (lost.until !== null && (target === lost.directory || lost.threads === 4)) {
      lost.threads += 1;
      lost.reached();
      await lost.until;
    }
    return real.stat(target);
  };
  const fs = { ...real, stat };
  return { ...fs, default: fs };
});

/** What the commands echo, in the order they were started. Windows also starts a taskkill for each. */
const started = vi.hoisted(() => [] as string[]);
vi.mock("node:child_process", async (original) => {
  const real = await original<typeof import("node:child_process")>();
  const spawn = (...args: Parameters<typeof real.spawn>): ReturnType<typeof real.spawn> => {
    const command = /echo (\w+)/.exec(args[1].join(" "));
    if (command) started.push(command[1]!);
    return real.spawn(...args);
  };
  return { ...real, spawn };
});

describe("a command in a directory whose disk does not answer", () => {
  let tmp: string;
  let sessions: Environment[];
  let diskIsBack: () => void;
  /** Settles when a command has come to the lost directory. */
  let reached: Promise<void>;

  beforeEach(async () => {
    tmp = await mkdtemp(path.join(tmpdir(), "penguin-cwd-"));
    sessions = [];
    started.length = 0;
    lost.threads = 0;
    lost.directory = path.join(tmp, "lost");
    await mkdir(lost.directory);
    lost.until = new Promise((resolve) => (diskIsBack = resolve));
    reached = new Promise((resolve) => (lost.reached = resolve));
  });
  afterEach(async () => {
    diskIsBack();
    lost.until = null;
    for (const session of sessions) await session.dispose();
    await rm(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  function session(workspaceDir: string): Environment {
    const environment = new Environment({
      workspaceDir,
      toolConfig: {
        customTools: [{ name: "exec_command", description: "shell", permission: "rw" }],
        mcpServers: [],
      },
    });
    sessions.push(environment);
    return environment;
  }

  let calls = 0;
  async function run(
    environment: Environment,
    args: { cmd: string; workdir?: string },
    signal?: AbortSignal,
  ) {
    let last: { output?: string; status?: ToolStatus } = {};
    for await (const record of environment.executeTool({
      toolCall: toolCall({
        name: "exec_command",
        arguments: JSON.stringify(args),
        toolCallId: `c${calls++}`,
      }),
      ...(signal ? { signal } : {}),
    })) {
      last = record.payload as typeof last;
    }
    return last;
  }

  it("waits for the disk, while another Session's command runs", async () => {
    const waiting = run(session(lost.directory), { cmd: "echo here" });
    await reached;
    expect(await run(session(tmp), { cmd: "echo elsewhere" })).toMatchObject({
      output: "elsewhere\n",
    });
    diskIsBack();
    expect(await waiting).toMatchObject({ status: "completed", output: "here\n" });
  });

  it("leaves the other Sessions' commands alone, however many of one turn wait", async () => {
    const lostSession = session(lost.directory);
    const turn = ["1", "2", "3", "4"].map((n) => run(lostSession, { cmd: `echo ${n}` }));
    await reached;
    expect(await run(session(tmp), { cmd: "echo elsewhere" })).toMatchObject({
      output: "elsewhere\n",
    });
    diskIsBack();
    expect((await Promise.all(turn)).map(({ output }) => output)).toEqual([
      "1\n",
      "2\n",
      "3\n",
      "4\n",
    ]);
  });

  it("starts before the later commands of its turn, wherever they run", async () => {
    const environment = session(tmp);
    const turn = [
      run(environment, { cmd: "echo first", workdir: lost.directory }),
      run(environment, { cmd: "echo second" }),
    ];
    await reached;
    // Time enough for the second command to start, if it did not wait.
    await run(session(tmp), { cmd: "echo elsewhere" });
    diskIsBack();
    await Promise.all(turn);
    expect(started).toEqual(["elsewhere", "first", "second"]);
  });

  it("does not start once the call was stopped meanwhile", async () => {
    const stop = new AbortController();
    const waiting = run(session(lost.directory), { cmd: "echo ran" }, stop.signal);
    await reached;
    stop.abort();
    diskIsBack();
    expect(await waiting).toMatchObject({ status: "aborted" });
    expect(started).toEqual([]);
  });

  it("says only that it was stopped, also when the directory turns out to be gone", async () => {
    const stop = new AbortController();
    const waiting = run(session(lost.directory), { cmd: "echo ran" }, stop.signal);
    await reached;
    stop.abort();
    await rm(lost.directory, { recursive: true });
    diskIsBack();
    const { status, output } = await waiting;
    expect(status).toBe("aborted");
    expect(output).not.toContain(lost.directory);
  });
});
