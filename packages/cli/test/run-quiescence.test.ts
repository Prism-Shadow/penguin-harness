/**
 * `penguin run` and `penguin session input -m` return the agent's final answer: an idle
 * `task_state` that says background reports are still owed (`quiescent: false`) does not end
 * them (05 「一次性调用方等到静默」). Against the fake server's real SSE wire: the frames are
 * the server's shape, the marker included.
 *
 * - Given a Task that ends while a report is owed, `run` waits, renders the Task the report
 *   starts, and answers with that Task: exit code and `--json` text are the last Task's.
 * - Given owed work that settles without a report, `run` exits with the first Task's answer.
 * - Given a server from before the marker, `run` exits when the first Task ends, as before.
 * - Given Ctrl-C while `run` waits, the wait ends at once with the answer so far, exit 0,
 *   and nothing is aborted on the server; the report still arrives in the Session later.
 * - Given a first Task that failed, `run` exits 1 at once, owed reports or not.
 * - Given `session input -m` on an idle Session, the same wait applies.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  assistantText,
  partialText,
  requestBegin,
  requestEnd,
  taskBegin,
  taskEnd,
  userText,
  type AmspRecord,
} from "@prismshadow/penguin-core";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { cli } from "../src/index.js";
import { FakeServer } from "@prismshadow/penguin-cli-runtime/testing";
import type { FakeSessionState } from "@prismshadow/penguin-cli-runtime/testing";

const t = getMessages("en");

/** What the engine streams for one text reply: the partial stream, then the complete message. */
function streamedText(text: string): AmspRecord[] {
  return [
    partialText("start"),
    partialText("delta", text),
    partialText("stop"),
    assistantText(text),
  ];
}

/** One Task answering `text`. */
const turn = (text: string): AmspRecord[] => [taskBegin(), ...streamedText(text), taskEnd()];

/** The Task a background report starts: the notice as its input, then the answer. */
const reportTurn = (text: string): AmspRecord[] => [
  taskBegin(),
  userText("[background_task_done]\nThe build finished: exit code 0"),
  ...streamedText(text),
  taskEnd(),
];

const STATUS = "The build is running; I will report when it finishes.";
const ANSWER = "The build passed.";

let server: FakeServer;
let uninstall: () => void;
let stdout: string[];
let outSpy: { mockRestore(): void };
let errSpy: { mockRestore(): void };

beforeEach(() => {
  server = new FakeServer();
  uninstall = server.install();
  stdout = [];
  outSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout.push(String(chunk));
    return true;
  });
  errSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
});
afterEach(() => {
  outSpy.mockRestore();
  errSpy.mockRestore();
  uninstall();
});

const out = () => stdout.join("");

/** Starts a command; `settled()` says whether it has returned yet. */
function start(args: string[]) {
  let done = false;
  const command = cli(args).finally(() => {
    done = true;
  });
  return { command, settled: () => done };
}

/** The Session `run` created, once its task POST has run its first Task. */
async function firstTaskRan(): Promise<FakeSessionState> {
  await vi.waitFor(() => expect([...server.sessions.values()][0]?.tasks).toHaveLength(1));
  // Let the command read the first Task's frames, through its idle.
  await new Promise((resolve) => setTimeout(resolve, 50));
  return [...server.sessions.values()][0]!;
}

describe("penguin run waits for owed background reports", () => {
  it("answers with the Task the report starts, not the status before it", async () => {
    server.onTask = () => turn(STATUS);
    server.reportsOwedByTask = 1;
    const run = start(["run", "-m", "build it", "--json"]);
    const session = await firstTaskRan();

    expect(run.settled()).toBe(false);
    server.deliverReport(session.sessionId, reportTurn(ANSWER));

    expect(await run.command).toBe(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: session.sessionId,
      status: "completed",
      text: ANSWER,
    });
  });

  it("renders both Tasks when not --json", async () => {
    server.onTask = () => turn(STATUS);
    server.reportsOwedByTask = 1;
    const run = start(["run", "-m", "build it"]);
    const session = await firstTaskRan();
    server.deliverReport(session.sessionId, reportTurn(ANSWER));

    expect(await run.command).toBe(0);
    expect(out()).toContain(STATUS);
    expect(out()).toContain(ANSWER);
  });

  it("exits with the first answer when the owed work settles without a report", async () => {
    server.onTask = () => turn(STATUS);
    server.reportsOwedByTask = 1;
    const run = start(["run", "-m", "build it", "--json"]);
    const session = await firstTaskRan();

    expect(run.settled()).toBe(false);
    server.settleReports(session.sessionId);

    expect(await run.command).toBe(0);
    expect(JSON.parse(out())).toMatchObject({ status: "completed", text: STATUS });
  });

  it("exits when the first Task ends against a server from before the marker", async () => {
    server.onTask = () => turn(STATUS);
    server.reportsOwedByTask = 1;
    server.quiescenceMarker = false;

    expect(await cli(["run", "-m", "build it", "--json"])).toBe(0);
    expect(JSON.parse(out())).toMatchObject({ status: "completed", text: STATUS });
  });

  it("Ctrl-C while it waits ends the wait with the answer so far and aborts nothing", async () => {
    server.onTask = () => turn(STATUS);
    server.reportsOwedByTask = 1;
    const before = new Set(process.listeners("SIGINT"));
    const run = start(["run", "-m", "build it", "--json"]);
    const session = await firstTaskRan();
    const onSigint = process.listeners("SIGINT").find((l) => !before.has(l))!;

    onSigint("SIGINT");

    expect(await run.command).toBe(0);
    expect(JSON.parse(out())).toMatchObject({ status: "completed", text: STATUS });
    expect(session.aborts).toBe(0);
    expect(server.requests.some((r) => r.method === "POST" && r.path.endsWith("/abort"))).toBe(
      false,
    );
    // The work runs on: its report still starts a Task of the Session's.
    server.deliverReport(session.sessionId, reportTurn(ANSWER));
    expect(session.owedReports).toBe(0);
  });

  it("says the wait ended when Ctrl-C ends it in the rendered form", async () => {
    server.onTask = () => turn(STATUS);
    server.reportsOwedByTask = 1;
    const before = new Set(process.listeners("SIGINT"));
    const run = start(["run", "-m", "build it"]);
    await firstTaskRan();
    process.listeners("SIGINT").find((l) => !before.has(l))!("SIGINT");

    expect(await run.command).toBe(0);
    expect(out()).toContain(t.waitEnded());
    expect(out()).not.toContain(t.taskInterrupted());
  });

  it("exits 1 at once when the first Task failed, reports owed or not", async () => {
    server.onTask = () => [
      taskBegin(),
      requestBegin(),
      requestEnd("fatal", { errorCode: "auth", errorMessage: "401 bad key" }),
      taskEnd(),
    ];
    server.reportsOwedByTask = 1;

    expect(await cli(["run", "-m", "build it", "--json"])).toBe(1);
    expect(JSON.parse(out())).toMatchObject({ status: "failed" });
  });
});

describe("penguin session input waits for owed background reports", () => {
  it("answers with the Task the report starts", async () => {
    const session = server.addSession({ sessionId: "session-2026-12-18-10-00-00-b0b0b0b1" });
    server.onTask = () => turn(STATUS);
    server.reportsOwedByTask = 1;
    const input = start(["session", "input", "b0b0b0b1", "-m", "build it", "--json"]);
    await vi.waitFor(() => expect(session.tasks).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(input.settled()).toBe(false);
    server.deliverReport(session.sessionId, reportTurn(ANSWER));

    expect(await input.command).toBe(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: session.sessionId,
      status: "completed",
      text: ANSWER,
    });
  });
});
