/** File calls that are stopped while their disk stalls: they change nothing any more. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { toolCall } from "@prismshadow/amsp/records";
import type { ToolStatus } from "@prismshadow/amsp/records";
import { Environment } from "../src/environment/index.js";

/**
 * While `until` is set, the disk does not come back from `step`: from flushing a file tool's
 * write, or from looking up a link.
 */
const stall = vi.hoisted(() => ({
  step: "flush" as "flush" | "readlink",
  until: null as Promise<void> | null,
  reached: (): void => undefined,
}));
vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof import("node:fs/promises")>();
  const stalled = async (step: typeof stall.step): Promise<void> => {
    if (stall.until === null || stall.step !== step) return;
    stall.reached();
    await stall.until;
  };
  const writeFile = async (...args: Parameters<typeof real.writeFile>): Promise<void> => {
    await real.writeFile(...args);
    if (String(args[0]).includes(".tmp-")) await stalled("flush");
  };
  const readlink = async (target: string): Promise<string> => {
    await stalled("readlink");
    return real.readlink(target);
  };
  const fs = { ...real, writeFile, readlink };
  return { ...fs, default: fs };
});

let tmp: string;
let env: Environment;
let calls = 0;

beforeEach(async () => {
  tmp = await mkdtemp(path.join(tmpdir(), "penguin-stopped-"));
  env = new Environment({
    workspaceDir: tmp,
    toolConfig: {
      customTools: ["write_file", "edit_file"].map((name) => ({
        name,
        description: name,
        permission: "rw" as const,
      })),
      mcpServers: [],
    },
  });
});

afterEach(async () => {
  stall.until = null;
  await env.dispose();
  await rm(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

async function call(name: string, args: Record<string, unknown>, signal: AbortSignal) {
  let last: { output?: string; status?: ToolStatus } = {};
  for await (const record of env.executeTool({
    toolCall: toolCall({ name, arguments: JSON.stringify(args), toolCallId: `c${calls++}` }),
    signal,
  })) {
    last = record.payload as typeof last;
  }
  return last;
}

describe("a file call that was stopped while its disk stalled", () => {
  /** Runs a call into the stall and stops it there; the disk then goes on. */
  async function stopInStall(step: typeof stall.step, name: string, args: Record<string, unknown>) {
    let diskIsBack = (): void => undefined;
    stall.step = step;
    stall.until = new Promise((resolve) => (diskIsBack = resolve));
    const stalled = new Promise<void>((resolve) => (stall.reached = resolve));
    const stop = new AbortController();
    const stopped = call(name, args, stop.signal);
    await stalled;
    stop.abort();
    diskIsBack();
    expect(await stopped).toMatchObject({ status: "aborted" });
  }

  it.each([
    ["write_file", { file_path: "f.txt", content: "stopped\n" }],
    ["edit_file", { file_path: "f.txt", old_string: "old", new_string: "stopped" }],
  ])("%s leaves the file as it is", async (name, args) => {
    const file = path.join(tmp, "f.txt");
    await writeFile(file, "old\n");
    await stopInStall("flush", name, args);
    expect(await readFile(file, "utf8")).toBe("old\n");
    expect(await readdir(tmp)).toEqual(["f.txt"]);
  });

  it("write_file creates no directory", async () => {
    const args = { file_path: "new/dir/f.txt", content: "stopped\n" };
    await stopInStall("readlink", "write_file", args);
    expect(await readdir(tmp)).toEqual([]);
  });
});
