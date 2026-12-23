/** The directory a command starts in, when its disk does not answer. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { toolCall } from "@prismshadow/amsp/records";
import type { ToolStatus } from "@prismshadow/amsp/records";
import { Environment } from "../src/environment/index.js";

/** While `until` is set, a look at `directory` does not come back. */
const lost = vi.hoisted(() => ({
  directory: "",
  until: null as Promise<void> | null,
  reached: (): void => undefined,
}));
vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof import("node:fs/promises")>();
  const stat = async (target: string): ReturnType<typeof real.stat> => {
    if (lost.until !== null && target === lost.directory) {
      lost.reached();
      await lost.until;
    }
    return real.stat(target);
  };
  const fs = { ...real, stat };
  return { ...fs, default: fs };
});

const started = vi.hoisted(() => ({ processes: 0 }));
vi.mock("node:child_process", async (original) => {
  const real = await original<typeof import("node:child_process")>();
  const spawn = (...args: Parameters<typeof real.spawn>): ReturnType<typeof real.spawn> => {
    started.processes += 1;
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

  async function run(workspaceDir: string, cmd: string, signal?: AbortSignal) {
    const session = new Environment({
      workspaceDir,
      toolConfig: {
        customTools: [{ name: "exec_command", description: "shell", permission: "rw" }],
        mcpServers: [],
      },
    });
    sessions.push(session);
    let last: { output?: string; status?: ToolStatus } = {};
    for await (const record of session.executeTool({
      toolCall: toolCall({
        name: "exec_command",
        arguments: JSON.stringify({ cmd }),
        toolCallId: "c",
      }),
      ...(signal ? { signal } : {}),
    })) {
      last = record.payload as typeof last;
    }
    return last;
  }

  it("waits for the disk, while another Session's command runs", async () => {
    const waiting = run(lost.directory, "echo here");
    await reached;
    expect(await run(tmp, "echo elsewhere")).toMatchObject({ output: "elsewhere\n" });
    diskIsBack();
    expect(await waiting).toMatchObject({ status: "completed", output: "here\n" });
  });

  it("does not start once the call was stopped meanwhile", async () => {
    const stop = new AbortController();
    const waiting = run(lost.directory, "echo ran", stop.signal);
    await reached;
    started.processes = 0;
    stop.abort();
    diskIsBack();
    expect(await waiting).toMatchObject({ status: "aborted" });
    expect(started.processes).toBe(0);
  });

  it("says only that it was stopped, also when the directory turns out to be gone", async () => {
    const stop = new AbortController();
    const waiting = run(lost.directory, "echo ran", stop.signal);
    await reached;
    stop.abort();
    await rm(lost.directory, { recursive: true });
    diskIsBack();
    const { status, output } = await waiting;
    expect(status).toBe("aborted");
    expect(output).not.toContain(lost.directory);
  });
});
