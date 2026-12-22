/**
 * The calls of one turn (execution/call-order.ts): they run side by side, except that a call
 * sees the file writes the model placed before it. Every turn here is started the way the engine
 * starts one: each call right after the one before, none waited for.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { toolCall } from "@prismshadow/amsp/records";
import type { ToolStatus } from "@prismshadow/amsp/records";
import { CallOrder, type FileAccess } from "../src/environment/execution/call-order.js";
import { Environment } from "../src/environment/index.js";
import { BUILTIN_TOOL_FACTORIES } from "../src/environment/tools/registry.js";

describe("which earlier calls a call waits for", () => {
  const command: FileAccess = "any";
  const poll: FileAccess = "none";
  const write: FileAccess = { writes: "/w/a" };
  const read: FileAccess = { reads: "/w/a" };
  const writeOther: FileAccess = { writes: "/w/b" };
  const readOther: FileAccess = { reads: "/w/b" };

  it.each<[string, FileAccess, FileAccess, boolean]>([
    ["a file write passes a command", command, write, false],
    ["a file write waits for a write of the same file", write, write, true],
    ["a file write waits for a read of the same file", read, write, true],
    ["a file write passes work on another file", writeOther, write, false],
    ["a file write passes a read of another file", readOther, write, false],
    ["a file write passes a poll", poll, write, false],
    ["a read waits for a write of the same file", write, read, true],
    ["a read passes a write of another file", writeOther, read, false],
    ["a read passes a read of the same file", read, read, false],
    ["a read passes a command", command, read, false],
    ["a command waits for a file write", write, command, true],
    ["a command passes a command", command, command, false],
    ["a command passes a read", read, command, false],
    ["a poll passes a file write", write, poll, false],
  ])("%s", (_rule, earlier, later, waits) => {
    const order = new CallOrder();
    order.enter(earlier);
    expect(order.enter(later).turn !== null).toBe(waits);
  });

  it("waits until every call it follows has left, and for no call that comes after it", async () => {
    const order = new CallOrder();
    const first = order.enter(read);
    const second = order.enter(write);
    const place = order.enter(write);
    order.enter(write);
    let turnCame = false;
    const turn = place.turn!.then(() => (turnCame = true));
    first.leave();
    await new Promise((resolve) => setImmediate(resolve));
    expect(turnCame).toBe(false);
    second.leave();
    await turn;
  });

  it("does not wait for a call that is over", () => {
    const order = new CallOrder();
    order.enter(write).leave();
    expect(order.enter(command).turn).toBeNull();
  });
});

describe("a turn of calls on one file", () => {
  const BLOCKER = "__blocker__";
  const EDIT_LIMIT_MS = 60_000;
  let tmp: string;
  let env: Environment;
  let originalHome: string | undefined;
  let calls = 0;
  /** Ends the blocker's call. */
  let release: () => void;

  beforeEach(async () => {
    tmp = await mkdtemp(path.join(tmpdir(), "penguin-order-"));
    originalHome = process.env.HOME;
    process.env.HOME = tmp; // A login shell reads no profile of the developer's
    const released = new Promise<void>((resolve) => (release = resolve));
    // A write of f.txt that goes on until it is released.
    BUILTIN_TOOL_FACTORIES[BLOCKER] = (definition) => ({
      name: BLOCKER,
      definition,
      fileAccess: () => ({ writes: path.join(tmp, "f.txt") }),
      // eslint-disable-next-line require-yield
      async *execute() {
        await released;
      },
    });
    env = new Environment({
      workspaceDir: tmp,
      toolConfig: {
        customTools: ["exec_command", "read_file", "edit_file", "write_file", BLOCKER].map(
          (name) => ({
            name,
            description: name,
            permission: "rw" as const,
            ...(name === "edit_file" ? { timeoutMs: EDIT_LIMIT_MS } : {}),
            ...(name === BLOCKER ? { timeoutMs: 0 } : {}), // No limit
          }),
        ),
        mcpServers: [],
      },
    });
  });

  afterEach(async () => {
    delete BUILTIN_TOOL_FACTORIES[BLOCKER];
    await env.dispose();
    if (originalHome === undefined) delete process.env.HOME;
    else process.env.HOME = originalHome;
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
  const edit = (from: string, to: string, signal?: AbortSignal) =>
    call("edit_file", { file_path: "f.txt", old_string: from, new_string: to }, signal);
  const content = () => readFile(path.join(tmp, "f.txt"), "utf8");

  it("applies edits in the order they were written, each on the result of the last", async () => {
    await writeFile(path.join(tmp, "f.txt"), "v0\n");
    const steps = Array.from({ length: 12 }, (_, i) => edit(`v${i}`, `v${i + 1}`));
    for (const { status } of await Promise.all(steps)) expect(status).toBe("completed");
    expect(await content()).toBe("v12\n");
  });

  it("shows a read the edit before it, whatever name the read uses", async () => {
    await writeFile(path.join(tmp, "f.txt"), "before\n");
    const [, relative, absolute] = await Promise.all([
      edit("before", "after"),
      call("read_file", { file_path: "./sub/../f.txt" }),
      call("read_file", { file_path: path.join(tmp, "f.txt") }),
    ]);
    expect(relative.output).toContain("after");
    expect(absolute.output).toContain("after");
  });

  it("shows a command the edit before it", async () => {
    await writeFile(path.join(tmp, "f.txt"), "before\n");
    const [, command] = await Promise.all([
      edit("before", "after"),
      call("exec_command", { cmd: "cat f.txt" }),
    ]);
    expect(command.output).toBe("after\n");
  });

  it("holds no file write back behind a command: a command may wait for what a later call writes", async () => {
    const [command] = await Promise.all([
      call("exec_command", { cmd: "until [ -e go ]; do sleep 0.02; done; echo seen" }),
      call("write_file", { file_path: "go", content: "x" }),
    ]);
    expect(command.output).toBe("seen\n");
  });

  it("runs commands side by side", async () => {
    // Each ends only when the other has started.
    const meet = (mine: string, other: string) =>
      call("exec_command", { cmd: `touch ${mine}; until [ -e ${other} ]; do sleep 0.02; done` });
    const ends = await Promise.all([meet("a", "b"), meet("b", "a")]);
    expect(ends.map((end) => end.status)).toEqual(["completed", "completed"]);
  });

  it("ends the wait of a call that is stopped, and leaves the file alone", async () => {
    await writeFile(path.join(tmp, "f.txt"), "one\n");
    const stop = new AbortController();
    const blocker = call(BLOCKER, {});
    const waiting = edit("one", "ONE", stop.signal);
    stop.abort();
    expect(await waiting).toMatchObject({
      status: "aborted",
      output: "[interrupted: tool aborted by user]",
    });
    expect(await content()).toBe("one\n");
    release();
    await blocker;
  });

  it("does not count the wait against the waiting tool's time limit", async () => {
    await writeFile(path.join(tmp, "f.txt"), "one\n");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const blocker = call(BLOCKER, {});
      const waiting = edit("one", "ONE");
      await vi.advanceTimersByTimeAsync(10 * EDIT_LIMIT_MS);
      release();
      await blocker;
      expect((await waiting).status).toBe("completed");
    } finally {
      vi.useRealTimers();
    }
  });

  it("tells the host of a call only when its turn has come: before that nothing can go to the background", async () => {
    const blocker = call(BLOCKER, {});
    const waiting = call("exec_command", { cmd: "sleep 60" });
    const id = `c${calls - 1}`;
    await new Promise((resolve) => setImmediate(resolve)); // It has come to its wait
    expect(env.detachToolCall(id)).toBe("not_running");
    expect(env.listToolCalls().map((c) => c.toolCallId)).not.toContain(id);
    release();
    await blocker;
    await vi.waitUntil(() => env.detachToolCall(id) === "detached");
    expect((await waiting).status).toBe("completed");
  });
});
