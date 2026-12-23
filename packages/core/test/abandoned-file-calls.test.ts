/**
 * File calls whose disk does not answer: what they still may do after their end, and what they
 * may cost other Sessions and the rest of the process. Only the waits of the harness are faked;
 * files, pipes, threads and helper processes are real.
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

/** More than a stopped call takes to end, whatever its tool does. */
const CALL_ENDS_MS = 6_000;
const realTime = globalThis.setTimeout;
const realSleep = (ms: number) => new Promise<void>((resolve) => realTime(resolve, ms));

let tmp: string;
let env: Environment;
let sessions: Environment[];
let calls = 0;

function newSession(options: Partial<ConstructorParameters<typeof Environment>[0]> = {}) {
  const session = new Environment({
    workspaceDir: tmp,
    toolConfig: {
      customTools: ["read_file", "write_file", "edit_file"].map((name) => ({
        name,
        description: name,
        permission: "rw" as const,
      })),
      mcpServers: [],
    },
    ...options,
  });
  sessions.push(session);
  return session;
}

beforeEach(async () => {
  tmp = await mkdtemp(path.join(tmpdir(), "penguin-abandoned-"));
  sessions = [];
  env = newSession();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(async () => {
  vi.useRealTimers();
  stall.until = null;
  for (const session of sessions) await session.dispose();
  await rm(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

async function call(
  name: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
  session = env,
) {
  let last: { output?: string; status?: ToolStatus } = {};
  for await (const record of session.executeTool({
    toolCall: toolCall({ name, arguments: JSON.stringify(args), toolCallId: `c${calls++}` }),
    ...(signal ? { signal } : {}),
  })) {
    last = record.payload as typeof last;
  }
  return last;
}

describe("a file call that was stopped while its disk stalled", () => {
  /** Runs a call into the stall, stops it, and hands back what lets the disk go on. */
  async function stopInStall(step: typeof stall.step, name: string, args: Record<string, unknown>) {
    let diskIsBack = (): void => undefined;
    stall.step = step;
    stall.until = new Promise((resolve) => (diskIsBack = resolve));
    const stalled = new Promise<void>((resolve) => (stall.reached = resolve));
    const stop = new AbortController();
    const stopped = call(name, args, stop.signal);
    await stalled;
    stop.abort();
    await vi.advanceTimersByTimeAsync(CALL_ENDS_MS);
    expect(await stopped).toMatchObject({ status: "aborted" });
    return diskIsBack;
  }

  it.each([
    ["write_file", { file_path: "f.txt", content: "stopped\n" }],
    ["edit_file", { file_path: "f.txt", old_string: "old", new_string: "stopped" }],
  ])("%s does not touch the file once the disk is back", async (name, args) => {
    const file = path.join(tmp, "f.txt");
    await writeFile(file, "old\n");
    const diskIsBack = await stopInStall("flush", name, args);
    await writeFile(file, "newer\n");
    diskIsBack();
    // The tool is through when its temporary file is gone.
    while ((await readdir(tmp)).length > 1);
    expect(await readFile(file, "utf8")).toBe("newer\n");
  });

  it("write_file creates no directory once the disk is back", async () => {
    const args = { file_path: "new/dir/f.txt", content: "stopped\n" };
    const diskIsBack = await stopInStall("readlink", "write_file", args);
    diskIsBack();
    await realSleep(100);
    expect(await readdir(tmp)).toEqual([]);
  });
});

describe.skipIf(process.platform === "win32")("file calls stuck on a disk that is gone", () => {
  const PIPES = 8; // More than this process's file threads and those of a helper together
  const pipe = (i: number): string => path.join(tmp, `pipe${i}`);

  beforeEach(async () => {
    // Opening a pipe nobody writes to holds a thread for good, as a lost network mount does.
    for (let i = 0; i < PIPES; i += 1) execFileSync("mkfifo", [pipe(i)]);
    await writeFile(path.join(tmp, "f.txt"), "one\n");
  });
  afterEach(async () => {
    // A writer lets the waiting opens through. The open is sync: it needs no thread.
    const ends = Array.from({ length: PIPES }, (_, i) => openSync(pipe(i), constants.O_RDWR));
    await realSleep(100);
    for (const fd of ends) closeSync(fd);
  });

  /** Lets the harness's waits pass quickly, and real work happen, until `run` has ended. */
  async function ended<T>(run: Promise<T>): Promise<T> {
    let done = false;
    const mark = (): void => void (done = true);
    run.then(mark, mark);
    while (!done) {
      await vi.advanceTimersByTimeAsync(100);
      await realSleep(5);
    }
    return run;
  }

  it("hold up neither the server nor another Session, sandboxed or not", async () => {
    const stop = new AbortController();
    const stuck = Array.from({ length: PIPES }, (_, i) =>
      call("write_file", { file_path: pipe(i), content: "x" }, stop.signal),
    );
    const read = call("read_file", { file_path: "f.txt" }, undefined, newSession());
    expect(await ended(read)).toMatchObject({ status: "completed" });
    const sandboxed = newSession({
      confineSpawn: () => (argv) => ({ argv: [...argv], env: { PENGUIN_TEST_HELPER: "1" } }),
    });
    const args = { file_path: "f.txt", old_string: "one", new_string: "two" };
    const edit = call("edit_file", args, undefined, sandboxed);
    expect(await ended(edit)).toMatchObject({ status: "completed" });
    expect((await stat(path.join(tmp, "f.txt"))).size).toBe(4); // The server's own file work

    stop.abort();
    for (const { status } of await ended(Promise.all(stuck))) expect(status).toBe("aborted");
  });

  it("leave the file tools of their own Session at work once they are stopped", async () => {
    const stop = new AbortController();
    const stuck = Array.from({ length: PIPES }, (_, i) =>
      call("write_file", { file_path: pipe(i), content: "x" }, stop.signal),
    );
    // They all come to their pipes, on a thread or in the helper.
    for (let i = 0; i < 30; i += 1) {
      await vi.advanceTimersByTimeAsync(100);
      await realSleep(10);
    }
    stop.abort();
    for (const { status } of await ended(Promise.all(stuck))) expect(status).toBe("aborted");
    const write = call("write_file", { file_path: "g.txt", content: "x\n" });
    expect(await ended(write)).toMatchObject({ status: "completed" });
    expect(await readFile(path.join(tmp, "g.txt"), "utf8")).toBe("x\n");
  });
});
