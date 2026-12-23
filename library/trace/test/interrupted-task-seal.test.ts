/**
 * A Session's running state read from its Trace, and the close a crash-left Task gets
 * (TraceService.taskRunState / sealInterruptedTasks):
 *
 * - Given a child whose last Task is open in a Trace this process is writing, then it reads
 *   running, and the seal leaves it alone.
 * - Given a child whose Task a process exit left open (begun before this server started, the
 *   last line torn), when the Session is sealed, then the child's Trace gets one abort with
 *   `server_shutdown` and a task_end on lines of their own, and reads stopped.
 * - Given the exit came as the next Trace file was opened, before its first record was in, then the
 *   close goes to the last file the Task wrote to and the Session goes on from there; also when a server
 *   before this one had closed the Task in that empty file.
 * - Given the seal ran once, when it runs again — in this process or the next — then nothing
 *   more is written.
 * - Given a finished child, then it reads stopped with when its Task began and closed.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  abortEvent,
  assistantText,
  findLatestTraceFile,
  sessionMeta,
  subagentEvent,
  taskBegin,
  taskEnd,
  tracesDir,
  userText,
} from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import { makeTraceHarness } from "./helpers.js";

const PROJECT = "proj";
const AGENT = "default_agent";
const PARENT = "session-2026-07-09-10-00-00-aaaa0001";
const CHILD = "session-2026-07-09-10-00-01-bbbb0002";
const PARENT_ROW = {
  projectId: PROJECT,
  agentId: AGENT,
  sessionId: PARENT,
  createdAt: "2026-07-09T10:00:00.000Z",
};

function meta(sessionId: string): AmspRecord {
  return sessionMeta({
    session_id: sessionId,
    model_id: "m",
    provider: "custom",
    model_context_window: 1000,
    system_prompt: "",
    agent_state: `/root/${PROJECT}/${AGENT}/agent_state`,
    workspace: "/tmp/w",
    source: "user",
  });
}

function at<M extends AmspRecord>(record: M, timestamp: string): M {
  return { ...record, timestamp };
}

function tracePath(root: string, sessionId: string, index = 1): string {
  return path.join(
    root,
    "projects",
    PROJECT,
    "agents",
    AGENT,
    "traces",
    "2026-07-09",
    `${sessionId}_00${index}.jsonl`,
  );
}

async function writeTrace(root: string, sessionId: string, text: string): Promise<void> {
  await fs.mkdir(path.dirname(tracePath(root, sessionId)), { recursive: true });
  await fs.writeFile(tracePath(root, sessionId), text, "utf8");
}

const lines = (records: AmspRecord[]): string =>
  records.map((r) => JSON.stringify(r)).join("\n") + "\n";

/** The record types on the file's lines, as a tolerant reader sees them (a torn line reads as "torn"). */
async function readTypes(root: string, sessionId: string): Promise<string[]> {
  const text = await fs.readFile(tracePath(root, sessionId), "utf8");
  return text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => {
      let record: AmspRecord;
      try {
        record = JSON.parse(line) as AmspRecord;
      } catch {
        return "torn";
      }
      const p = record.payload as { type?: string; error_code?: string };
      return p.type === "abort" ? `abort:${p.error_code}` : (p.type ?? record.type);
    });
}

describe("a Session's running state from its Trace, and the close a crash-left Task gets", () => {
  let root: string;
  let harness: ReturnType<typeof makeTraceHarness>;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-trace-seal-"));
    harness = makeTraceHarness(root);
    await writeTrace(
      root,
      PARENT,
      lines([
        meta(PARENT),
        at(taskBegin(), "2026-07-09T10:00:00.500Z"),
        userText("survey the logs in the background"),
        at(subagentEvent(CHILD), "2026-07-09T10:00:01.000Z"),
        at(taskEnd(), "2026-07-09T10:00:02.000Z"),
      ]),
    );
  });
  afterEach(async () => {
    harness.close();
    await fs.rm(root, { recursive: true, force: true });
  });

  it("reads a child whose Task this process opened as running, and leaves it open", async () => {
    const began = new Date(Date.now() + 1_000).toISOString();
    await writeTrace(root, CHILD, lines([meta(CHILD), at(taskBegin(), began), userText("survey")]));

    await harness.service.sealInterruptedTasks(PARENT_ROW);

    expect(await harness.service.taskRunState(PROJECT, AGENT, CHILD)).toEqual({
      running: true,
      taskBeganAt: began,
    });
    expect(await readTypes(root, CHILD)).toEqual(["session_meta", "task_begin", "text"]);
  });

  it("closes a Task a process exit left open, once, on a line of its own", async () => {
    // The crash tore the last line: it has no newline.
    await writeTrace(
      root,
      CHILD,
      lines([meta(CHILD), at(taskBegin(), "2026-07-09T10:00:01.500Z"), userText("survey")]) +
        JSON.stringify(assistantText("reading the first")).slice(0, 20),
    );
    expect((await harness.service.taskRunState(PROJECT, AGENT, CHILD)).running).toBe(true);

    await harness.service.sealInterruptedTasks(PARENT_ROW);
    await harness.service.sealInterruptedTasks(PARENT_ROW);

    const state = await harness.service.taskRunState(PROJECT, AGENT, CHILD);
    expect(state.running).toBe(false);
    expect(state.taskBeganAt).toBe("2026-07-09T10:00:01.500Z");
    expect(state.lastTaskEnd).toBeDefined();
    // The torn fragment stays a skipped line; the close follows it, once.
    expect(await readTypes(root, CHILD)).toEqual([
      "session_meta",
      "task_begin",
      "text",
      "torn",
      "abort:server_shutdown",
      "task_end",
    ]);
    const text = await fs.readFile(tracePath(root, CHILD), "utf8");

    // The next server process finds the Task closed and writes nothing.
    const next = makeTraceHarness(root);
    try {
      await next.service.sealInterruptedTasks(PARENT_ROW);
      expect(await fs.readFile(tracePath(root, CHILD), "utf8")).toBe(text);
    } finally {
      next.close();
    }
  });

  it.each([
    ["empty", ""],
    ["cut off in its first line", '{"type":"session_me'],
  ])("closes the Task where it began when the next file is %s", async (_, content) => {
    const records = [meta(CHILD), at(taskBegin(), "2026-07-09T10:00:01.500Z"), userText("survey")];
    await writeTrace(root, CHILD, lines(records));
    const next = tracePath(root, CHILD, 2);
    await fs.writeFile(next, content);
    const goesOnFrom = async () =>
      (await findLatestTraceFile(tracesDir(root, PROJECT, AGENT), CHILD))?.path;

    await harness.service.sealInterruptedTasks(PARENT_ROW);

    expect((await harness.service.taskRunState(PROJECT, AGENT, CHILD)).running).toBe(false);
    const closed = ["session_meta", "task_begin", "text", "abort:server_shutdown", "task_end"];
    expect(await readTypes(root, CHILD)).toEqual(closed);
    expect(await fs.readFile(next, "utf8")).toBe(content);
    expect(await goesOnFrom()).toBe(tracePath(root, CHILD));

    // As a server from before this left it.
    await writeTrace(root, CHILD, lines(records));
    await fs.writeFile(next, `${content}\n${lines([abortEvent("server_shutdown"), taskEnd()])}`);
    expect(await goesOnFrom()).toBe(tracePath(root, CHILD));
  });

  it("reads a finished child as stopped, with when its Task began and closed", async () => {
    await writeTrace(
      root,
      CHILD,
      lines([
        meta(CHILD),
        at(taskBegin(), "2026-07-09T10:00:01.500Z"),
        userText("survey"),
        assistantText("all clear"),
        at(taskEnd(), "2026-07-09T10:00:09.000Z"),
      ]),
    );
    await harness.service.sealInterruptedTasks(PARENT_ROW);
    expect(await harness.service.taskRunState(PROJECT, AGENT, CHILD)).toEqual({
      running: false,
      taskBeganAt: "2026-07-09T10:00:01.500Z",
      lastTaskEnd: "2026-07-09T10:00:09.000Z",
    });
    expect(await readTypes(root, CHILD)).toEqual([
      "session_meta",
      "task_begin",
      "text",
      "text",
      "task_end",
    ]);
  });
});
