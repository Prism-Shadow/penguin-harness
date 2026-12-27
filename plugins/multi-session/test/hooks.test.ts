/**
 * The three scripts, run as the harness runs them: Node processes with JSON on stdin, over a
 * Session's scratchpad and Trace.
 *
 * - The dispatcher is told how to hand work out and which workers it has; a worker with the mode on
 *   is not.
 * - A message to a worker is noted, so that an older report no longer counts.
 * - A worker that ends without a report is asked for one, once for each message; one that reported,
 *   was stopped or failed is not.
 * - In any other Session the scripts for workers say and write nothing.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const HOOKS = path.resolve(import.meta.dirname, "../hooks");

let root: string;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-multi-session-"));
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

const scratchpad = (id: string) => path.join(root, "scratchpad", id);
const recordFile = (id: string, name: string) => path.join(scratchpad(id), "multi-session", name);
async function put(id: string, name: string, value: object): Promise<void> {
  await fs.mkdir(path.dirname(recordFile(id, name)), { recursive: true });
  await fs.writeFile(recordFile(id, name), JSON.stringify(value));
}

function run(script: string, input: object): { decision?: string; context?: string } | undefined {
  const { stdout, status, stderr } = spawnSync(process.execPath, [path.join(HOOKS, script)], {
    input: JSON.stringify(input),
    encoding: "utf8",
  });
  expect(status, stderr).toBe(0);
  return stdout.trim() === "" ? undefined : (JSON.parse(stdout) as object);
}
const prompt = (script: string, id: string) =>
  run(script, {
    hook: "user_prompt",
    session_id: id,
    scratchpad_dir: scratchpad(id),
    prompt: "Hi",
  });

/** A run of the Session that ended with these records. */
async function stop(id: string, ...payloads: object[]) {
  const trace = path.join(root, "trace.jsonl");
  const records = [
    { type: "session_meta", payload: { agent_state: path.join(root, "agent_state") } },
    ...payloads.map((payload) => ({ type: "event_msg", payload })),
  ];
  await fs.writeFile(trace, records.map((r) => JSON.stringify(r)).join("\n"));
  return run("stop.mjs", { hook: "stop", session_id: id, trace_path: trace });
}
const completed = { type: "request_end", status: "completed" };
const task = { conversation: "chat", title: "Fix the cart" };

describe("in the conversation", () => {
  it("tells the Agent to hand work out, and names the workers it has", async () => {
    expect(prompt("start.mjs", "chat")?.context).toBeDefined();
    await put("chat", "workers.json", { workers: ["w1", "deleted"] });
    await put("w1", "worker.json", task);
    const context = prompt("start.mjs", "chat")?.context;
    expect(context).toContain("Fix the cart (w1)");
    expect(context).not.toContain("deleted");
  });

  it("does not tell a worker to hand its work on", async () => {
    await put("w1", "worker.json", task);
    expect(prompt("start.mjs", "w1")).toBeUndefined();
  });
});

describe("in a worker", () => {
  beforeEach(() => put("w1", "worker.json", task));

  it("asks for the report a finished run owes, once for each message", async () => {
    expect(prompt("worker.mjs", "w1")?.context).toContain("penguin worker report");
    expect((await stop("w1", completed))?.decision).toBe("continue");
    expect(await stop("w1", completed)).toBeUndefined();
    prompt("worker.mjs", "w1");
    expect((await stop("w1", completed))?.decision).toBe("continue");
  });

  it("counts a report only if it came after the last message", async () => {
    const reported = (atMs: number) =>
      put("w1", "worker.json", { ...task, report: { at: new Date(atMs).toISOString() } });
    prompt("worker.mjs", "w1");
    await reported(Date.now() + 1000);
    expect(await stop("w1", completed)).toBeUndefined();
    await reported(Date.now() - 60_000);
    expect((await stop("w1", completed))?.decision).toBe("continue");
  });

  it("asks nothing after a stop or a failure", async () => {
    prompt("worker.mjs", "w1");
    expect(
      await stop("w1", completed, { type: "abort", error_code: "user_abort" }),
    ).toBeUndefined();
    expect(await stop("w1", { type: "request_end", status: "fatal" })).toBeUndefined();
  });
});

it("leaves every other Session alone", async () => {
  expect(prompt("worker.mjs", "plain")).toBeUndefined();
  expect(await stop("plain", completed)).toBeUndefined();
  await expect(fs.access(scratchpad("plain"))).rejects.toThrow();
});
