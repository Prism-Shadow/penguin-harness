/**
 * File calls that ended without their tool, because a disk does not answer: what they still
 * may do afterwards, and what they may cost the rest of the process. Only the waits of the
 * harness are faked; files, pipes and threads are real.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { closeSync, constants, openSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { toolCall } from "@prismshadow/amsp/records";
import type { ToolStatus } from "@prismshadow/amsp/records";
import { Environment } from "../src/environment/index.js";

/**
 * While `until` is set, a file tool's write is on the disk but its flush does not come back.
 * `opening` hears of every file that is about to be read.
 */
const stall = vi.hoisted(() => ({
  until: null as Promise<void> | null,
  reached: (): void => undefined,
  opening: (_file: string): void => undefined,
}));
vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof import("node:fs/promises")>();
  const slowWriteFile = async (...args: Parameters<typeof real.writeFile>): Promise<void> => {
    await real.writeFile(...args);
    if (stall.until === null || !String(args[0]).includes(".tmp-")) return;
    stall.reached();
    await stall.until;
  };
  const reportedReadFile = (...args: Parameters<typeof real.readFile>) => {
    const reading = real.readFile(...args);
    stall.opening(String(args[0]));
    return reading;
  };
  const fs = { ...real, writeFile: slowWriteFile, readFile: reportedReadFile };
  return { ...fs, default: fs };
});

/** More than a stopped call takes to end, whatever its tool does. */
const CALL_ENDS_MS = 6_000;
const realTime = globalThis.setTimeout;
const realSleep = (ms: number) => new Promise<void>((resolve) => realTime(resolve, ms));

let tmp: string;
let env: Environment;
let calls = 0;

beforeEach(async () => {
  tmp = await mkdtemp(path.join(tmpdir(), "penguin-abandoned-"));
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
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(async () => {
  vi.useRealTimers();
  stall.until = null;
  await env.dispose();
  await rm(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

async function call(name: string, args: Record<string, unknown>, signal?: AbortSignal) {
  let last: { output?: string; status?: ToolStatus } = {};
  for await (const record of env.executeTool({
    toolCall: toolCall({ name, arguments: JSON.stringify(args), toolCallId: `c${calls++}` }),
    ...(signal ? { signal } : {}),
  })) {
    last = record.payload as typeof last;
  }
  return last;
}

describe("a file call that was stopped while its disk stalled", () => {
  it.each([
    ["write_file", { file_path: "f.txt", content: "stopped\n" }],
    ["edit_file", { file_path: "f.txt", old_string: "old", new_string: "stopped" }],
  ])("%s does not touch the file once the disk is back", async (name, args) => {
    const file = path.join(tmp, "f.txt");
    await writeFile(file, "old\n");
    let diskIsBack = (): void => undefined;
    stall.until = new Promise((resolve) => (diskIsBack = resolve));
    const stalled = new Promise<void>((resolve) => (stall.reached = resolve));
    const stop = new AbortController();
    const stopped = call(name, args, stop.signal);
    await stalled;
    stop.abort();
    await vi.advanceTimersByTimeAsync(CALL_ENDS_MS);
    expect(await stopped).toMatchObject({ status: "aborted" });

    await writeFile(file, "newer\n");
    diskIsBack();
    // The tool is through when its temporary file is gone.
    while ((await readdir(tmp)).length > 1);
    expect(await readFile(file, "utf8")).toBe("newer\n");
  });
});

describe.skipIf(process.platform === "win32")("file calls stuck on a disk that is gone", () => {
  const PIPES = 4; // As many as Node has file threads
  const pipe = (i: number): string => path.join(tmp, `pipe${i}`);

  beforeEach(() => {
    // Opening a pipe nobody writes to holds a thread, as a lost network mount does.
    for (let i = 0; i < PIPES; i += 1) execFileSync("mkfifo", [pipe(i)]);
  });
  afterEach(async () => {
    stall.opening = () => undefined;
    // A writer lets the waiting opens through; without a thread to spare, only a sync call can be one.
    const ends = Array.from({ length: PIPES }, (_, i) => openSync(pipe(i), constants.O_RDWR));
    await realSleep(100);
    for (const fd of ends) closeSync(fd);
  });

  it("leave threads to the rest of the server, and the next file call says what is wrong", async () => {
    for (let i = 0; i < PIPES; i += 1) {
      const stop = new AbortController();
      const atItsPipe = new Promise<void>((resolve) => {
        stall.opening = (file) => file === pipe(i) && resolve();
      });
      const stuck = call("write_file", { file_path: pipe(i), content: "x" }, stop.signal);
      // A call that gets no thread never comes to its pipe.
      await Promise.race([atItsPipe, realSleep(200)]);
      stop.abort();
      await vi.advanceTimersByTimeAsync(CALL_ENDS_MS);
      expect(await stuck).toMatchObject({ status: "aborted" });
    }
    expect((await stat(tmp)).isDirectory()).toBe(true);

    const next = call("write_file", { file_path: "elsewhere.txt", content: "x" });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await next).toMatchObject({
      status: "fatal",
      output: expect.stringContaining("file tools are blocked"),
    });
  });
});
