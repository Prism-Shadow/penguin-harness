/**
 * Server-backed command wiring, driven through `cli()` in-process against the fake
 * server: run (foreground/background/json, goal exit codes and round lines, the `cli` source
 * of every Session it creates and the retired `--source`, `--title`), session ls, session
 * input (steer vs task), session log, agent ls/create, project ls, cost, schedule ls.
 *
 * Refusals that name the fix, where the case happens:
 * - Given a server that refuses a request with no credential, when no API token is available,
 *   then the error names PENGUIN_API_TOKEN and the token file it looked for.
 * - Given schedule add with --session-id and a new-session flag, or schedule update with --enable
 *   and --disable, the command is refused before any request, naming the flags that collide.
 * - A log tail starting inside a compaction hides its draft in text and retains all raw JSON records.
 * - Given session log --timeout without -f, it is refused before any request, naming -f/--follow.
 * - Given a Project that asks before every tool call and no terminal to ask on, when a call of
 *   `penguin run` without --approve needs an approval, the run is stopped on the server and exits
 *   1 naming --approve, under --json too; with --approve given, the input is read for the answer.
 * - Given the same with `penguin session input -m`, the run the message started is stopped the same
 *   way; a run it only steered goes on with the call undecided, and the command exits 3.
 * - Given a command that leaves a run on the server, it names the command that shows the question
 *   and takes the answer, and `--json` counts the calls that wait, or says that one may. After a
 *   wait (`--timeout`, a poll) an open question is exit 3 with `approval_waiting`; `--background`
 *   and `--timeout 0` do not wait and exit 0. A Session that never asks, or whose calls are
 *   refused rather than asked about, is left without a word.
 * - Given a question on this command's own input that gets no answer: `--timeout` still ends the
 *   command, which leaves the call undecided, and so do the end of the run and the loss of the
 *   server (exit 1); a second question whose turn comes after the deadline is not asked.
 * - Given such a question, when the server asks about the same call again, then the first was
 *   answered elsewhere, not stopped; when an answer gets no reply or a gateway's error, then it is
 *   said to be unconfirmed, and only a refusal is said to have decided nothing.
 * - Given a Session whose last run failed or was stopped, a poll still prints its last answer, names
 *   the reason and exits 1; what comes after that run, a run that has just begun and a history
 *   without Task records say nothing. A run without an end has failed when the Session stays idle,
 *   as after a crash; one that ends while the poll reads is told by that end. While the disk
 *   refuses records, the history lacks them: the poll says that it can't tell, and exits 1.
 * - Given --json and a command that fails itself, stdout holds one object with the error: a busy
 *   Session, and a server that is gone. Once the message is on its way, only a refusal of the
 *   message is `failed`; a lost connection, a refused stream, a 5xx and an answer that breaks off
 *   leave the run `unknown`, or a script would send the message twice.
 * - Given `penguin run --approve always-ask --json` on an EOF stdin, when two `approval_request`
 *   events arrive in one turn, both are denied without hanging, stdout stays valid JSON, and the
 *   prompt goes to stderr; without `--json`, the prompt stays on stdout.
 */
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  abortEvent,
  approvalDecision,
  assistantText,
  buildModelSwitchMessage,
  compactionBegin,
  compactionEnd,
  hookEvent,
  partialText,
  requestBegin,
  requestEnd,
  taskBegin,
  taskEnd,
  toolCall,
  userText,
  type AmspRecord,
} from "@prismshadow/penguin-core";
import { apiTokenPath, denyActivePrompt, getMessages } from "@prismshadow/penguin-server/cli";
import { cli } from "../src/index.js";

import { SESSION_TITLE_MAX } from "../src/server-session.js";
import { FakeServer } from "./fake-server.js";

/** What the engine really streams for one text reply: the partial stream, then the complete message. */
function streamedText(text: string): AmspRecord[] {
  return [
    partialText("start"),
    partialText("delta", text),
    partialText("stop"),
    assistantText(text),
  ];
}

const t = getMessages("en");

/** The command a run left behind is answered with: it names the server and the data root, as they were to this command. */
const answer = (sessionId: string) => {
  const root = process.env.PENGUIN_HOME!;
  const home =
    process.platform === "win32" ? `$env:PENGUIN_HOME='${root}'; ` : `PENGUIN_HOME=${root} `;
  return `${home}penguin chat --resume ${sessionId} --server http://127.0.0.1:7399`;
};

/** A call that waits for a person. */
const waitingCall = toolCall({ name: "exec_command", arguments: "{}", toolCallId: "c1" });

let server: FakeServer;
let uninstall: () => void;
let stdout: string[];
let stderr: string[];
let outSpy: { mockRestore(): void };
let errSpy: { mockRestore(): void };

beforeEach(() => {
  server = new FakeServer();
  uninstall = server.install();
  stdout = [];
  stderr = [];
  outSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout.push(String(chunk));
    return true;
  });
  errSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr.push(String(chunk));
    return true;
  });
});
afterEach(() => {
  outSpy.mockRestore();
  errSpy.mockRestore();
  uninstall();
});

const out = () => stdout.join("");
const err = () => stderr.join("");

describe("penguin run", () => {
  it("creates a Session (client:'cli'), posts the task, renders the reply, exits 0", async () => {
    server.onTask = () => streamedText("hello from the model");
    const code = await cli(["run", "-m", "say hi"]);
    expect(code).toBe(0);
    const session = [...server.sessions.values()][0]!;
    expect(session.tasks).toHaveLength(1);
    expect((session.tasks[0]!.input as Array<{ text: string }>)[0]!.text).toBe("say hi");
    const create = server.requests.find((r) => r.method === "POST" && r.path.endsWith("/sessions"));
    expect(create?.body?.client).toBe("cli");
    // The default Workspace is the CLI's cwd, resolved locally.
    expect(create?.body?.workspace).toBe(process.cwd());
    expect(out()).toContain("hello from the model");
  });

  it("records every Session it creates as a cli Session", async () => {
    expect(await cli(["run", "-m", "q", "--background"])).toBe(0);
    const create = server.requests.find((r) => r.method === "POST" && r.path.endsWith("/sessions"));
    expect(create?.body?.source).toBe("cli");
  });

  it("accepts the retired --source benchmark as a no-op with a note, and refuses any other value", async () => {
    expect(await cli(["run", "-m", "q", "--background", "--source", "benchmark"])).toBe(0);
    expect(stderr.join("")).toContain(t.run.sourceIgnored());
    const create = server.requests.find((r) => r.method === "POST" && r.path.endsWith("/sessions"));
    expect(create?.body?.source).toBe("cli");

    stderr.length = 0;
    expect(await cli(["run", "-m", "q", "--source", "schedule"])).toBe(1);
    expect(stderr.join("")).toContain("--source");
    // Refused before anything reached the server: still the one Session from above.
    expect(server.sessions.size).toBe(1);
  });

  it("--background posts and exits with the session id, no stream", async () => {
    const code = await cli(["run", "-m", "long job", "--background"]);
    expect(code).toBe(0);
    const session = [...server.sessions.values()][0]!;
    expect(out()).toContain(session.sessionId);
    expect(server.requests.some((r) => r.path.endsWith("/stream"))).toBe(false);
    expect(session.tasks).toHaveLength(1);
  });

  it("--json prints {sessionId, status, text} and nothing else on stdout", async () => {
    server.onTask = () => [assistantText("first"), assistantText("second")];
    const code = await cli(["run", "-m", "q", "--json"]);
    expect(code).toBe(0);
    const parsed = JSON.parse(out()) as { sessionId: string; status: string; text: string };
    expect(parsed.status).toBe("completed");
    expect(parsed.text).toBe("first\nsecond");
    expect(parsed.sessionId).toBe([...server.sessions.keys()][0]);
  });

  it("--session reuses an existing Session by fragment and refuses workspace/model overrides", async () => {
    const existing = server.addSession({ sessionId: "session-2026-08-25-10-00-00-feed0001" });
    const code = await cli(["run", "-m", "again", "--session", "feed0001"]);
    expect(code).toBe(0);
    expect(existing.tasks).toHaveLength(1);
    expect(server.sessions.size).toBe(1); // no new Session was created

    const bad = await cli(["run", "-m", "x", "--session", "feed0001", "--workspace", "/tmp"]);
    expect(bad).toBe(1);
    expect(stderr.join("")).toContain("--session");
  });

  it("a goal run exits non-zero unless the goal completed", async () => {
    // The fake emits no goal hook stop event, which reads as "did not complete".
    const code = await cli(["run", "-m", "objective", "--goal", "500k"]);
    expect(code).toBe(1);
    const session = [...server.sessions.values()][0]!;
    expect(session.tasks[0]!.goal).toEqual({ budget: 500_000 });
  });

  it("a goal run prints one line per round: another package's context riding round 1 is not a round", async () => {
    // The stream of a goal on an Agent with a second user_prompt package: the objective and
    // the goal protocol (both published by the server), the other package's context (core
    // sends it right behind them), round 1's work, the goal hook's `continue`, round 2.
    server.onTask = () => [
      userText("raise coverage"),
      userText("goal protocol for the first pass", "harness"),
      userText("The local time is 10:00.", "harness"),
      ...streamedText("first pass done"),
      hookEvent({ hook: "stop", name: "goal", decision: "continue" }),
      userText("goal protocol for the second pass", "harness"),
      ...streamedText("second pass done"),
    ];
    await cli(["run", "-m", "raise coverage", "--goal", "500k"]);
    const printed = (round: number) => out().split(t.goalRound(round)).length - 1;
    expect([1, 2, 3].map(printed)).toEqual([1, 1, 0]);
  });

  it("--thinking pins the Session before the task (a PATCH); the task body carries no level", async () => {
    await cli(["run", "-m", "q", "--thinking", "high"]);
    const session = [...server.sessions.values()][0]!;
    expect(session.patches).toContainEqual({ thinkingLevel: "high" });
    expect("thinkingLevel" in (session.tasks[0] as object)).toBe(false);
  });

  it("--title names the new Session with a PATCH (the manual rename; nothing else is affected)", async () => {
    await cli(["run", "-m", "q", "--title", "Quarterly report"]);
    const session = [...server.sessions.values()][0]!;
    expect(session.patches).toContainEqual({ title: "Quarterly report" });
    expect(session.title).toBe("Quarterly report");
    // The title is not part of the creation body — the POST stays as before.
    const create = server.requests.find((r) => r.method === "POST" && r.path.endsWith("/sessions"));
    expect("title" in (create?.body ?? {})).toBe(false);
  });

  it("--title with --background renames before the early exit; --session renames the reused Session", async () => {
    await cli(["run", "-m", "long job", "--background", "--title", "Batch 1"]);
    const created = [...server.sessions.values()][0]!;
    expect(created.patches).toContainEqual({ title: "Batch 1" });
    expect(created.tasks).toHaveLength(1); // the task still posted

    const existing = server.addSession({ sessionId: "session-2026-08-25-11-00-00-feed0002" });
    expect(await cli(["run", "-m", "again", "--session", "feed0002", "--title", "Rework"])).toBe(0);
    expect(existing.patches).toContainEqual({ title: "Rework" });
    expect(server.sessions.size).toBe(2); // no new Session was created
  });

  it("--title is checked client-side before any Session is created", async () => {
    for (const bad of ["  ", "x".repeat(121)]) {
      const code = await cli(["run", "-m", "q", "--title", bad]);
      expect(code).toBe(1);
      expect(stderr.join("")).toContain(
        t.common.titleInvalid(bad.trim().length, SESSION_TITLE_MAX),
      );
    }
    expect(server.sessions.size).toBe(0); // a bad title leaves no orphaned Session
    expect(server.requests.some((r) => r.method === "PATCH")).toBe(false);
  });
});

describe("penguin session ls", () => {
  it("says which run is held by a call that needs approval", async () => {
    server.addSession({ sessionId: "session-2026-08-25-10-00-00-15000001", status: "running" });
    await cli(["session", "ls"]);
    expect(out()).toContain(t.ls.stateRunning());
    expect(out()).not.toContain(t.ls.stateWaiting());
    server.pendingApprovals = [{ type: "approval_request", toolCall: waitingCall }];
    await cli(["session", "ls"]);
    expect(out()).toContain(t.ls.stateWaiting());
  });

  it("lists sessions of every agent with short id / state / workspace tail; -a includes archived", async () => {
    server.addSession({ sessionId: "session-2026-08-25-10-00-00-11110000", title: "First" });
    server.addSession({
      sessionId: "session-2026-08-25-10-00-00-22220000",
      archived: true,
      workspace: "/repos/deep/path",
    });
    const code = await cli(["session", "ls"]);
    expect(code).toBe(0);
    expect(out()).toContain("11110000");
    expect(out()).toContain("First");
    expect(out()).not.toContain("22220000");

    stdout.length = 0;
    await cli(["session", "ls", "-a"]);
    expect(out()).toContain("22220000");
    expect(out()).toContain("path"); // workspace tail, not the whole path column value
  });

  it("leaves out the Sessions penguin run created, which are archived until kept; -a lists them", async () => {
    server.addSession({ sessionId: "session-2026-08-25-10-00-00-c4a70001", title: "Chat" });
    expect(await cli(["run", "-m", "batch job", "--background"])).toBe(0);
    const run = [...server.sessions.values()].find((s) => s.title !== "Chat")!;
    stdout.length = 0;
    await cli(["session", "ls"]);
    expect(out()).toContain("c4a70001");
    expect(out()).not.toContain(run.sessionId.slice(-8));

    stdout.length = 0;
    await cli(["session", "ls", "-a"]);
    expect(out()).toContain(run.sessionId.slice(-8));
  });

  it("cuts a long title before an emoji that straddles the 40th character", async () => {
    // A cut between an emoji's two UTF-16 halves would print a lone half, which shows as `�`.
    server.addSession({
      sessionId: "session-2026-08-25-10-00-00-e3010001",
      title: `${"x".repeat(39)}\u{1F680} and more`,
    });
    expect(await cli(["session", "ls"])).toBe(0);
    expect(out()).toContain(`${"x".repeat(39)}  `);
  });

  it("lines up the column after a title with an emoji, whatever the emoji is made of", async () => {
    // Each emoji takes two terminal columns, but 2 (🚀), 3 (🛠️ with U+FE0F) or 5 (👨‍💻, a ZWJ
    // sequence) UTF-16 units, so STATE starts that many units minus two to the right.
    const titles = {
      e3010005: "\u{1F680} ship",
      e3010006: "\u{1F6E0}\uFE0F fix",
      e3010007: "\u{1F468}\u200D\u{1F4BB} code",
    };
    for (const [id, title] of Object.entries(titles)) {
      server.addSession({ sessionId: `session-2026-08-25-10-00-00-${id}`, title });
    }
    expect(await cli(["session", "ls"])).toBe(0);
    const lines = out().split("\n");
    const state = lines[0]!.indexOf("STATE");
    const at = (id: string) => lines.find((l) => l.startsWith(id))!.indexOf("idle");
    expect(at("e3010005")).toBe(state);
    expect(at("e3010006")).toBe(state + 1);
    expect(at("e3010007")).toBe(state + 3);
  });

  it("keeps or drops an emoji sequence at the 40th column whole", async () => {
    // `🛠️` (2 columns) ends exactly at column 40 and stays with its U+FE0F; `👨‍💻` would end at 41
    // and goes as a whole, leaving no half of the ZWJ sequence behind.
    server.addSession({
      sessionId: "session-2026-08-25-10-00-00-e3010008",
      title: `${"x".repeat(38)}\u{1F6E0}\u{FE0F} tail`,
    });
    server.addSession({
      sessionId: "session-2026-08-25-10-00-00-e3010009",
      title: `${"z".repeat(39)}\u{1F468}\u{200D}\u{1F4BB} tail`,
    });
    expect(await cli(["session", "ls"])).toBe(0);
    const text = out();
    expect(text).toContain(`${"x".repeat(38)}\u{1F6E0}\u{FE0F}  `);
    expect(text).toContain(`${"z".repeat(39)}   `);
    expect(text).not.toContain("\u{1F468}");
  });

  it("cuts a zh title to the 40 columns an English one gets", async () => {
    // A CJK character takes two terminal columns: 20 of them fill the title column.
    server.addSession({
      sessionId: "session-2026-08-25-10-00-00-e3010002",
      title: "发布".repeat(15),
    });
    server.addSession({ sessionId: "session-2026-08-25-10-00-00-e3010003", title: "y".repeat(45) });
    expect(await cli(["session", "ls"])).toBe(0);
    expect(out()).toContain(`${"发布".repeat(10)}  `);
    expect(out()).not.toContain(`${"发布".repeat(10)}发`);
    expect(out()).toContain(`${"y".repeat(40)}  `);
    expect(out()).not.toContain("y".repeat(41));
  });

  it("cuts a title before a CJK character that would end past the 40th column", async () => {
    server.addSession({
      sessionId: "session-2026-08-25-10-00-00-e3010004",
      title: `${"x".repeat(39)}中文标题`,
    });
    expect(await cli(["session", "ls"])).toBe(0);
    expect(out()).toContain(`${"x".repeat(39)}  `);
    expect(out()).not.toContain("中");
  });

  it("--json prints the raw rows", async () => {
    server.addSession({});
    await cli(["session", "ls", "--json"]);
    const rows = JSON.parse(out()) as Array<{ sessionId: string }>;
    expect(rows).toHaveLength(1);
  });

  it("prints the local date instead of 'now' when lastActiveAt is ahead of the clock", async () => {
    server.addSession({
      sessionId: "session-2099-06-15-12-00-00-f0000001",
      title: "ClockSkew",
      lastActiveAt: "2099-06-15T12:00:00.000Z",
    });
    expect(await cli(["session", "ls"])).toBe(0);
    expect(out()).toContain("2099-06-15");
    expect(out()).not.toMatch(/\bnow\b/);
  });

  it("lists the most recently active Session first, across agents, the higher id first on a tie", async () => {
    server.agents.push({ ...server.agents[0]!, agentId: "helper", name: "Helper" });
    const at = (hour: string) => `2026-08-25T${hour}:00:00.000Z`;
    // Created first, active last: activity, not creation, puts it on top.
    server.addSession({
      sessionId: "session-2026-08-25-08-00-00-0a000001",
      createdAt: at("08"),
      lastActiveAt: at("12"),
    });
    server.addSession({
      sessionId: "session-2026-08-25-09-00-00-0b000002",
      createdAt: at("09"),
      lastActiveAt: at("11"),
    });
    // Another agent's, listed after the first agent's rows, yet first on the tie by its id.
    server.addSession({
      sessionId: "session-2026-08-25-10-00-00-0c000003",
      agentId: "helper",
      createdAt: at("10"),
      lastActiveAt: at("11"),
    });

    await cli(["session", "ls", "--json"]);

    const rows = JSON.parse(out()) as Array<{ sessionId: string }>;
    expect(rows.map((r) => r.sessionId.slice(-8))).toEqual(["0a000001", "0c000003", "0b000002"]);
  });

  it("leaves subagent and company Sessions out, with -a too", async () => {
    server.addSession({ sessionId: "session-2026-08-25-10-00-00-5e550001", title: "Mine" });
    server.addSession({ sessionId: "session-2026-08-25-10-00-00-5ab00002", source: "subagent" });
    server.addSession({ sessionId: "session-2026-08-25-10-00-00-c0de0003", source: "company" });

    for (const args of [
      ["session", "ls"],
      ["session", "ls", "-a"],
    ]) {
      stdout.length = 0;
      await cli(args);
      expect(out()).toContain("5e550001");
      expect(out()).not.toContain("5ab00002");
      expect(out()).not.toContain("c0de0003");
    }
  });
});

describe("penguin session input", () => {
  it("running session -> steer; idle -> task; --timeout 0 returns right after delivery", async () => {
    const running = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-abcd0001",
      status: "running",
    });
    let code = await cli(["session", "input", "abcd0001", "-m", "note this", "--timeout", "0"]);
    expect(code).toBe(0);
    expect(running.steers).toHaveLength(1);
    expect(running.tasks).toHaveLength(0);
    expect(out()).toContain("still running"); // the delivered/still-running note
    expect(server.requests.some((r) => r.path.endsWith("/stream"))).toBe(false); // no wait at all

    stdout.length = 0;
    const idle = server.addSession({ sessionId: "session-2026-08-25-10-00-00-abcd0002" });
    code = await cli([
      "session",
      "input",
      "abcd0002",
      "-m",
      "new turn",
      "--timeout",
      "0s",
      "--json",
    ]);
    expect(code).toBe(0);
    expect(idle.tasks).toHaveLength(1);
    expect(JSON.parse(out())).toEqual({ sessionId: idle.sessionId, status: "running" });
  });

  it("default waits and renders the turn; an idle session gets a new task", async () => {
    server.onTask = () => streamedText("turn output");
    const idle = server.addSession({ sessionId: "session-2026-08-25-10-00-00-abcd0003" });
    const code = await cli(["session", "input", "abcd0003", "-m", "hello"]);
    expect(code).toBe(0);
    expect(idle.tasks).toHaveLength(1);
    expect(out()).toContain("turn output");
  });
});

describe("penguin session input on a busy Session", () => {
  const summarize = { mode: "summarize", reason: "manual" } as const;
  /** The run ahead: a compaction whose summary text must not read as the message's reply. */
  const compaction = [
    compactionBegin({ ...summarize, context: 1000, turns: 1 }),
    assistantText("the compaction's summary"),
    compactionEnd({ ...summarize, status: "completed" }),
  ];

  it("sends one task request asking to steer if busy, never a separate /steer", async () => {
    server.onTask = () => streamedText("done");
    const idle = server.addSession({ sessionId: "session-2026-08-25-10-00-00-a70a0001" });

    expect(await cli(["session", "input", "a70a0001", "-m", "go", "--json"])).toBe(0);

    expect(server.requests.some((r) => r.path.endsWith("/steer"))).toBe(false);
    expect(idle.tasks[0]).toMatchObject({ steerIfBusy: true });
  });

  it("queued behind a compaction, waits for the run the message starts and reports its reply", async () => {
    server.onTask = () => [taskBegin(), ...streamedText("the reply"), taskEnd()];
    const s = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-a70a0002",
      status: "compacting",
    });

    const command = cli(["session", "input", "a70a0002", "-m", "next step", "--json"]);
    await vi.waitFor(() => expect(s.followUps).toHaveLength(1));
    server.finishRun(s.sessionId, compaction);

    expect(await command).toBe(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: s.sessionId,
      status: "completed",
      text: "the reply",
    });
    expect(s.tasks.map((b) => (b.input as Array<{ text: string }>)[0]!.text)).toEqual([
      "next step",
    ]);
  });

  it("Ctrl-C while the message is still queued withdraws it and leaves the run ahead alone", async () => {
    const s = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-a70a0003",
      status: "compacting",
    });
    const before = new Set(process.listeners("SIGINT"));

    const command = cli(["session", "input", "a70a0003", "-m", "never mind", "--json"]);
    await vi.waitFor(() => expect(s.followUps).toHaveLength(1));
    const onSigint = process.listeners("SIGINT").find((l) => !before.has(l))!;
    // The queued line has to reach the command before it knows which follow-up is its.
    await new Promise((resolve) => setTimeout(resolve, 50));
    onSigint("SIGINT");

    expect(await command).toBe(1);
    expect(s.followUps).toHaveLength(0);
    expect(s.aborts).toBe(0);
    expect(server.requests.some((r) => r.method === "DELETE")).toBe(true);
    expect(JSON.parse(out())).toEqual({ sessionId: s.sessionId, status: "aborted", text: "" });
  });

  it("a message withdrawn elsewhere while queued ends the wait as aborted, not as the run ahead", async () => {
    const s = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-a70a0004",
      status: "compacting",
    });

    const command = cli(["session", "input", "a70a0004", "-m", "scrap this", "--json"]);
    await vi.waitFor(() => expect(s.followUps).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 50));
    // Another client withdraws it: the queue empties while the compaction goes on.
    s.followUps.length = 0;
    server.emitServerEvent(s.sessionId, { type: "task_state", state: "compacting" });

    expect(await command).toBe(1);
    expect(s.aborts).toBe(0);
    expect(JSON.parse(out())).toEqual({ sessionId: s.sessionId, status: "aborted", text: "" });
  });
});

describe("a watched run that ends in failure", () => {
  const summarize = { mode: "summarize", reason: "context" } as const;

  it("a fatal request fails the run: --json reports failed with its error, exit 1", async () => {
    server.onTask = () => [
      taskBegin(),
      requestBegin(),
      requestEnd("fatal", { errorCode: "auth", errorMessage: "401 bad key" }),
      taskEnd(),
    ];

    expect(await cli(["run", "-m", "hello", "--json"])).toBe(1);

    expect(JSON.parse(out())).toMatchObject({
      status: "failed",
      text: "",
      error: { code: "auth", message: "401 bad key" },
    });
  });

  it("a request whose retries ran out fails the run; one that plans a retry and then completes does not", async () => {
    server.onTask = () => [
      taskBegin(),
      requestBegin(),
      requestEnd("retryable", { errorCode: "network", errorMessage: "502", retryInMs: 1000 }),
      requestBegin(),
      requestEnd("retryable", { errorCode: "network", errorMessage: "502 again" }),
      taskEnd(),
    ];
    expect(await cli(["run", "-m", "hello", "--json"])).toBe(1);
    expect(JSON.parse(out())).toMatchObject({
      status: "failed",
      error: { code: "network", message: "502 again" },
    });

    stdout.length = 0;
    server.onTask = () => [
      taskBegin(),
      requestBegin(),
      requestEnd("retryable", { errorCode: "network", errorMessage: "502", retryInMs: 1000 }),
      requestBegin(),
      assistantText("made it"),
      requestEnd("completed"),
      taskEnd(),
    ];
    expect(await cli(["run", "-m", "hello", "--json"])).toBe(0);
    expect(JSON.parse(out())).toEqual(expect.objectContaining({ status: "completed" }));
  });

  it("a summary request that fails inside a compaction that still completes is not the run's failure, nor its text the reply", async () => {
    server.onTask = () => [
      taskBegin(),
      requestBegin(),
      assistantText("the answer"),
      requestEnd("completed"),
      compactionBegin({ ...summarize, context: 9000, turns: 3 }),
      requestBegin(),
      assistantText("a half-written summary"),
      requestEnd("fatal", { errorCode: "network", errorMessage: "dropped" }),
      compactionEnd({ ...summarize, status: "completed", handoff: { text: "see the Trace" } }),
      taskEnd(),
    ];

    expect(await cli(["run", "-m", "hello", "--json"])).toBe(0);

    expect(JSON.parse(out())).toMatchObject({ status: "completed", text: "the answer" });
  });

  it("a failed compaction fails the run", async () => {
    server.onTask = () => [
      taskBegin(),
      compactionBegin({ ...summarize, context: 9000, turns: 3 }),
      compactionEnd({ ...summarize, status: "fatal", errorMessage: "no context could open" }),
      taskEnd(),
    ];

    expect(await cli(["run", "-m", "hello", "--json"])).toBe(1);

    expect(JSON.parse(out())).toMatchObject({
      status: "failed",
      error: { code: "compaction_failed", message: "no context could open" },
    });
  });

  it("an interrupted run is aborted, not failed", async () => {
    server.onTask = () => [taskBegin(), requestBegin(), abortEvent("user_abort"), taskEnd()];

    expect(await cli(["run", "-m", "hello", "--json"])).toBe(1);

    const parsed = JSON.parse(out()) as { status: string; error?: unknown };
    expect(parsed.status).toBe("aborted");
    expect(parsed.error).toBeUndefined();
  });

  it("session input -m reports a failed turn the same way", async () => {
    server.onTask = () => [
      taskBegin(),
      requestBegin(),
      requestEnd("fatal", { errorCode: "denied", errorMessage: "403 no access" }),
      taskEnd(),
    ];
    server.addSession({ sessionId: "session-2026-08-25-10-00-00-fa110001" });

    expect(await cli(["session", "input", "fa110001", "-m", "hello", "--json"])).toBe(1);

    expect(JSON.parse(out())).toMatchObject({
      status: "failed",
      error: { code: "denied", message: "403 no access" },
    });
  });
});

describe("--json when the command itself fails", () => {
  const ID = "session-2026-08-25-10-00-00-fa110002";
  const run = ["run", "--session", "fa110002", "-m", "hello", "--json"];

  it.each([
    ["run", run],
    ["run --timeout 0", [...run, "--timeout", "0"]],
    ["run --background", [...run, "--background"]],
  ])("%s prints an object for a busy Session", async (_which, argv) => {
    server.addSession({ sessionId: ID, status: "running" });
    expect(await cli(argv)).toBe(1);
    const said = JSON.parse(out()) as { error: { code: string; message: string } };
    expect(said).toMatchObject({
      sessionId: ID,
      status: "failed",
      text: "",
      error: { code: "task_in_progress" },
    });
    expect(stderr.join("")).toContain(said.error.message);
  });

  it.each([
    ["run", run],
    ["session input", ["session", "input", "fa110002", "-m", "hello", "--json"]],
  ])(
    "%s says that the run is unknown when the server goes away behind the message",
    async (_which, argv) => {
      server.addSession({ sessionId: ID });
      server.hangTasks = true;
      server.onTask = () => {
        setTimeout(() => server.vanish(), 50);
        return [taskBegin(), assistantText("as far as it came")];
      };
      expect(await cli(argv)).toBe(1);
      expect(JSON.parse(out())).toEqual({
        sessionId: ID,
        status: "unknown",
        text: "as far as it came",
        error: { code: "connection_lost", message: t.client.streamLost("fetch failed") },
      });
    },
    20_000,
  );

  it.each([
    ["run", ["run", "--session", ID, "-m", "hello", "--json"]],
    ["session input", ["session", "input", ID, "-m", "hello", "--json"]],
    ["session input without -m", ["session", "input", ID, "--json"]],
  ])(
    "%s names the refusal, not a lost connection, when there is no such Session",
    async (_which, argv) => {
      expect(await cli(argv)).toBe(1);
      expect(JSON.parse(out())).toMatchObject({
        status: "failed",
        error: { code: "session_not_found" },
      });
    },
  );

  /** The server takes the message and starts its run; what comes back of the answer is `spoiled`. */
  const spoilAnswer = (spoiled: () => Response) => {
    server.addSession({ sessionId: ID });
    server.hangTasks = true;
    const real = globalThis.fetch;
    return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const answer = await real(input, init);
      return init?.method === "POST" && String(input).endsWith("/tasks") ? spoiled() : answer;
    });
  };
  const gateway = (status: number, code: string) => () =>
    new Response(JSON.stringify({ error: { code, message: "Lost on the way." } }), {
      status,
      headers: { "content-type": "application/json" },
    });
  const brokenOff = () =>
    new Response(new ReadableStream({ start: (c) => c.error(new TypeError("terminated")) }), {
      status: 202,
      headers: { "content-type": "application/json" },
    });

  it.each([
    ["run", "a 502", run, gateway(502, "server_unreachable"), "server_unreachable"],
    [
      "session input",
      "a 504",
      ["session", "input", "fa110002", "-m", "hello", "--json"],
      gateway(504, "timeout"),
      "timeout",
    ],
    [
      "run --background",
      "an answer that breaks off",
      [...run, "--background"],
      brokenOff,
      "connection_lost",
    ],
  ])(
    "%s says `unknown` for a message that was taken, after %s",
    async (_which, _how, argv, spoiled, code) => {
      const spy = spoilAnswer(spoiled);
      try {
        expect(await cli(argv)).toBe(1);
      } finally {
        spy.mockRestore();
      }
      expect(server.sessions.get(ID)!.tasks).toHaveLength(1);
      expect(JSON.parse(out())).toMatchObject({
        sessionId: ID,
        status: "unknown",
        error: { code },
      });
    },
  );

  it("says `unknown`, with the server's own code, when the stream is refused behind the message", async () => {
    server.addSession({ sessionId: ID });
    server.hangTasks = true;
    server.onTask = () => {
      setTimeout(() => {
        server.sessions.delete(ID);
        server.dropStreams();
      }, 50);
      return [taskBegin(), assistantText("as far as it came")];
    };
    expect(await cli(run)).toBe(1);
    expect(JSON.parse(out())).toMatchObject({
      sessionId: ID,
      status: "unknown",
      text: "as far as it came",
      error: { code: "session_not_found" },
    });
  });

  it("says `failed` when nothing answers before the message is sent", async () => {
    server.vanish();
    expect(await cli(run)).toBe(1);
    expect(JSON.parse(out())).toMatchObject({
      status: "failed",
      text: "",
      error: { code: "connection_lost" },
    });
  });

  it.each([
    ["without -m", ["session", "input", "--json"]],
    ["with -m", ["session", "input", "-m", "hello", "--json"]],
  ])("session input %s prints an object for an Agent without any Session", async (_which, argv) => {
    expect(await cli(argv)).toBe(1);
    const said = JSON.parse(out()) as { error: { message: string } };
    expect(said).toMatchObject({ status: "failed", text: "", error: { code: "command_failed" } });
    expect(stderr.join("")).toContain(said.error.message);
  });

  it("prints no object for a value it refuses before it starts", async () => {
    expect(await cli([...run, "--timeout", "abc"])).toBe(1);
    expect(out()).toBe("");
    expect(stderr.join("")).toContain("abc");
  });

  it("prints no object without --json, nor for the command after it", async () => {
    server.addSession({ sessionId: ID, status: "running" });
    expect(await cli(run)).toBe(1);
    stdout.length = 0;
    expect(await cli(run.slice(0, -1))).toBe(1);
    expect(out()).not.toContain("{");
  });
});

describe("penguin session log", () => {
  it("with no session id, takes the most recently active of the person's Sessions", async () => {
    server.history = [assistantText("from the active one")];
    const active = server.addSession({
      sessionId: "session-2026-08-25-08-00-00-ac710001",
      createdAt: "2026-08-25T08:00:00.000Z",
      lastActiveAt: "2026-08-25T12:00:00.000Z",
    });
    // Created later and idle since; and a subagent run more recent than both.
    server.addSession({
      sessionId: "session-2026-08-25-10-00-00-1d1e0002",
      createdAt: "2026-08-25T10:00:00.000Z",
      lastActiveAt: "2026-08-25T10:00:00.000Z",
    });
    server.addSession({
      sessionId: "session-2026-08-25-12-30-00-5ab00003",
      source: "subagent",
      createdAt: "2026-08-25T12:30:00.000Z",
      lastActiveAt: "2026-08-25T12:30:00.000Z",
    });

    expect(await cli(["session", "log"])).toBe(0);

    expect(err()).toContain(t.client.latestSession(active.sessionId));
    expect(
      server.requests.some((r) => r.path === `/api/sessions/${active.sessionId}/messages`),
    ).toBe(true);
  });

  it("takes an id that matches a Session exactly, even when a longer id contains it", async () => {
    server.history = [assistantText("task one")];
    server.addSession({ sessionId: "task-1" });
    server.addSession({ sessionId: "task-10" });

    expect(await cli(["session", "log", "task-1"])).toBe(0);

    expect(out()).toContain("task one");
    expect(server.requests.some((r) => r.path === "/api/sessions/task-1/messages")).toBe(true);
  });

  it("refuses a blank session id rather than matching whatever Session there is", async () => {
    server.addSession({});

    expect(await cli(["session", "log", "  "])).toBe(1);

    expect(err()).toContain(t.client.sessionNotFound("  ", "default_project"));
    expect(server.requests.some((r) => r.path.endsWith("/messages"))).toBe(false);
  });

  it("renders history through the history renderer; --tail keeps the last n entries", async () => {
    server.history = [assistantText("one"), assistantText("two"), assistantText("three")];
    const s = server.addSession({ sessionId: "session-2026-08-25-10-00-00-10990001" });
    await cli(["session", "log", s.sessionId]);
    expect(out()).toContain("one");
    expect(out()).toContain("three");

    stdout.length = 0;
    await cli(["session", "log", s.sessionId, "--tail", "1"]);
    expect(out()).not.toContain("one");
    expect(out()).toContain("three");
  });
  it("counts raw records for --tail while keeping an already open compaction out of the transcript", async () => {
    const session = server.addSession();
    server.history = [
      userText("earlier input"),
      compactionBegin({ mode: "summarize", reason: "manual", context: 1000, turns: 1 }),
      assistantText("internal draft"),
      compactionEnd({ mode: "summarize", reason: "manual", status: "completed" }),
      assistantText("visible reply"),
    ];
    const args = ["session", "log", session.sessionId, "--tail", "3"];
    await cli(args);
    expect(out().trim()).toBe("visible reply");
    stdout.length = 0;
    await cli([...args, "--json"]);
    expect(JSON.parse(out())).toEqual(server.history.slice(-3));
  });

  it("renders in-place model switch handoffs in history without leading session_meta and while following live", async () => {
    const sid = "session-2026-08-25-10-00-00-10990002";
    const historyTrace = "/traces/10990002_001.jsonl";
    const liveTrace = "/traces/10990002_002.jsonl";
    server.addSession({ sessionId: sid });
    server.history = [
      userText("earlier prompt"),
      userText(buildModelSwitchMessage({ sessionId: sid, tracePath: historyTrace })),
    ];

    expect(await cli(["session", "log", "10990002", "--tail", "1"])).toBe(0);
    expect(out()).toContain(t.switchModelHandedOver(historyTrace));
    expect(out()).not.toContain("> [model_switch_from]");

    stdout.length = 0;
    server.history = [];
    const running = cli(["session", "log", "10990002", "-f", "--timeout", "1s"]);
    await vi.waitFor(() => {
      expect(server.requests.some((r) => r.path.endsWith(`/${sid}/stream`))).toBe(true);
    });
    server.emit(sid, userText(buildModelSwitchMessage({ sessionId: sid, tracePath: liveTrace })));
    expect(await running).toBe(0);
    expect(out()).toContain(t.switchModelHandedOver(liveTrace));
    expect(out()).not.toContain("> [model_switch_from]");
  });
});

describe("penguin agent / project", () => {
  it("agent ls prints the table; agent create posts id/name/plugins", async () => {
    await cli(["agent", "ls"]);
    expect(out()).toContain("default_agent");

    stdout.length = 0;
    const code = await cli([
      "agent",
      "create",
      "--agent-id",
      "helper",
      "--name",
      "Helper",
      "--plugins",
      "software-development, goal",
    ]);
    expect(code).toBe(0);
    const create = server.requests.find((r) => r.method === "POST" && r.path.endsWith("/agents"));
    expect(create?.body).toMatchObject({
      agentId: "helper",
      name: "Helper",
      plugins: ["software-development", "goal"],
    });
    expect(out()).toContain(t.agent.created("helper", "default_project"));
    // Outside a session the CLI names no author: the server records the person.
    expect(create?.body?.author).toBeUndefined();
  });

  it("agent ls cuts a zh description to the 60 columns an English one gets", async () => {
    server.agents[0]!.description = "负责整理".repeat(10);
    server.agents.push({
      ...server.agents[0]!,
      agentId: "english_agent",
      description: "z".repeat(70),
    });
    expect(await cli(["agent", "ls"])).toBe(0);
    expect(out()).toContain(`${"负责整理".repeat(7)}负责\n`);
    expect(out()).toContain(`${"z".repeat(60)}\n`);
  });

  it("agent create inside a session names the agent as the author, unless --author says otherwise", async () => {
    process.env.PENGUIN_SESSION_ID = "session-2026-11-07-10-00-00-ab12cd34";
    expect(await cli(["agent", "create", "--agent-id", "made_by_agent"])).toBe(0);
    expect(await cli(["agent", "create", "--agent-id", "for_a_person", "--author", "user"])).toBe(
      0,
    );
    const authors = server.requests
      .filter((r) => r.method === "POST" && r.path.endsWith("/agents"))
      .map((r) => [r.body?.agentId, r.body?.author]);
    expect(authors).toEqual([
      ["made_by_agent", "agent"],
      ["for_a_person", "user"],
    ]);
  });

  it("agent create sends explicit defaultPlugins boolean for --default-plugins, omission, and deprecated --no-default-plugins", async () => {
    expect(await cli(["agent", "create", "--agent-id", "seeded", "--default-plugins"])).toBe(0);
    expect(await cli(["agent", "create", "--agent-id", "usual"])).toBe(0);
    expect(await cli(["agent", "create", "--agent-id", "legacy_off", "--no-default-plugins"])).toBe(
      0,
    );
    const sent = server.requests
      .filter((r) => r.method === "POST" && r.path.endsWith("/agents"))
      .map((r) => [r.body?.agentId, r.body?.defaultPlugins]);
    // Explicit false ensures even older servers do not seed defaults when the flag is omitted.
    expect(sent).toEqual([
      ["seeded", true],
      ["usual", false],
      ["legacy_off", false],
    ]);
  });

  it("agent create refuses an unknown --author before sending anything", async () => {
    expect(await cli(["agent", "create", "--agent-id", "x", "--author", "robot"])).toBe(1);
    expect(stderr.join("")).toContain(t.agent.createAuthorInvalid("robot"));
    expect(server.requests.some((r) => r.method === "POST" && r.path.endsWith("/agents"))).toBe(
      false,
    );
  });

  it("project ls lists the reachable projects", async () => {
    await cli(["project", "ls"]);
    expect(out()).toContain("default_project");
  });
});

describe("penguin cost", () => {
  it("default prints the summary card (today / last7d / total)", async () => {
    const code = await cli(["cost"]);
    expect(code).toBe(0);
    expect(out()).toContain(t.cost.today());
    expect(out()).toContain(t.cost.last7d());
    expect(out()).toContain(t.cost.total());
    expect(out()).toContain("$2.25");
    expect(out()).toContain("$4.50+"); // hasUncosted marks a partial sum
  });

  it("--days sets from/to; --by maps to groupBy and prints the grouped table", async () => {
    server.usage = {
      ...server.usage,
      groups: [
        {
          key: "default_agent",
          cacheRead: 1,
          cacheWrite: 2,
          output: 3,
          total: 2048,
          requests: 4,
          cost: 1.25,
          hasUncosted: false,
        },
      ],
    };
    const code = await cli(["cost", "--days", "7", "--by", "agent"]);
    expect(code).toBe(0);
    const req = server.requests.find((r) => r.path.includes("/usage"));
    expect(req).toBeDefined();
    expect(out()).toContain("default_agent");
    expect(out()).toContain("2k");
    const bad = await cli(["cost", "--by", "bogus"]);
    expect(bad).toBe(1);
  });
});

describe("penguin schedule ls", () => {
  it("lists schedules with target and status markers; invalid files are marked", async () => {
    server.schedules = {
      schedules: [
        {
          name: "daily-report",
          prompt: "p",
          enabled: true,
          startAt: "2026-08-25T09:00:00.000Z",
          period: "1d",
          sessionId: "session-2026-08-25-10-00-00-dead0001",
          status: "active",
          lastFiredAt: "2026-08-25T09:00:00.000Z",
          queued: false,
        },
        {
          name: "expired-once",
          prompt: "p",
          enabled: true,
          startAt: "2026-01-01T00:00:00.000Z",
          status: "missed",
          queued: false,
        },
      ],
      invalidFiles: [{ name: "broken", error: "bad toml" }],
    };
    const code = await cli(["schedule", "ls"]);
    expect(code).toBe(0);
    expect(out()).toContain("daily-report");
    expect(out()).toContain("dead0001");
    expect(out()).toContain(t.schedule.newSession());
    expect(out()).toContain("missed");
    expect(out()).toContain("invalid");
    expect(out()).toContain("broken");
  });
});

describe("an approval nobody here can give", () => {
  /** Runs `argv` over an input that is no terminal: a pipe holding `piped`, left open. `isTTY`: at one. */
  async function runPiped(argv: string[], piped = "", isTTY = false): Promise<number> {
    const stdin = Object.assign(new PassThrough(), { isTTY, setRawMode: () => {} });
    stdin.write(piped);
    const realStdin = process.stdin;
    Object.defineProperty(process, "stdin", { value: stdin, configurable: true });
    const outputIsTTY = process.stdout.isTTY;
    process.stdout.isTTY = isTTY;
    try {
      return await cli(argv);
    } finally {
      Object.defineProperty(process, "stdin", { value: realStdin, configurable: true });
      process.stdout.isTTY = outputIsTTY;
    }
  }
  const run = ["run", "-m", "clean up"];
  /** What the server was told about the call: aborts of the run, and decisions on the call. */
  let decisions: unknown[];
  beforeEach(() => {
    decisions = [];
    server.pinnedApprovalMode = "always-ask";
    server.hangTasks = true;
    server.onTask = (session) => {
      server.emitServerEvent(session.sessionId, {
        type: "approval_request",
        toolCall: toolCall({ name: "exec_command", arguments: '{"cmd":"rm x"}', toolCallId: "c1" }),
      });
      return [];
    };
    server.onApproval = (session, _callId, body) => {
      decisions.push(body?.decision);
      server.finishRun(session.sessionId);
    };
  });

  it("stops the run and names --approve", async () => {
    expect(await runPiped(run)).toBe(1);
    expect(err()).toContain(t.run.approvalNoTerminal("exec_command", "always-ask"));
    expect(t.run.approvalNoTerminal("exec_command", "always-ask")).toContain("--approve");
    const session = [...server.sessions.values()][0]!;
    expect(session.aborts).toBe(1);
    expect(decisions).toEqual(["deny"]);
  });

  it("says of an existing Session that it would keep the mode", async () => {
    server.addSession({
      sessionId: "session-2026-08-25-10-00-00-a99a0001",
      approvalMode: "always-ask",
    });
    expect(await runPiped([...run, "--session", "a99a0001"])).toBe(1);
    const said = t.input.approvalNoTerminal("exec_command", "a99a0001");
    expect(err()).toContain(said);
    expect(said).toContain("the Session then keeps it");
  });

  it("says so in the --json object", async () => {
    expect(await runPiped([...run, "--json"])).toBe(1);
    expect(JSON.parse(out())).toMatchObject({
      status: "aborted",
      error: {
        code: "approval_no_terminal",
        message: t.run.approvalNoTerminal("exec_command", "always-ask"),
      },
    });
  });

  const input = ["session", "input", "a99a0004", "-m", "clean up"];
  it.each([
    ["run", run, false],
    ["run, told of it first", run, true],
    ["session input", input, false],
  ])(
    "does not call it a late answer that the run took its question along: %s",
    async (_name, argv, told) => {
      server.addSession({
        sessionId: "session-2026-08-25-10-00-00-a99a0004",
        approvalMode: "always-ask",
      });
      server.onAbort = ({ sessionId }) => {
        if (told) server.emitServerEvent(sessionId, { type: "approval_closed", toolCallId: "c1" });
      };
      server.onApproval = (session) => {
        server.finishRun(session.sessionId);
        return { status: 404, code: "not_found", message: "No such question." };
      };
      expect(await runPiped(argv)).toBe(1);
      const said = err() + out();
      expect(said).not.toContain(t.approveLate());
      expect(said).not.toContain(t.approveStopped());
      expect(said.split(t.approvalDecision("deny"))).toHaveLength(2);
    },
  );

  it("reads the answer from the input when --approve was given", async () => {
    expect(await runPiped([...run, "--approve", "always-ask"], "y\n")).toBe(0);
    expect(decisions).toEqual(["allow"]);
    expect([...server.sessions.values()][0]!.aborts).toBe(0);
  });

  it("answers the question by its own id: another may wait under the same tool call id", async () => {
    const answers: unknown[] = [];
    server.onTask = (session) => {
      server.emitServerEvent(session.sessionId, {
        type: "approval_request",
        id: "question-1",
        toolCall: toolCall({ name: "exec_command", arguments: "{}", toolCallId: "c1" }),
        origin: ["session-child"],
      });
      return [];
    };
    server.onApproval = (session, _callId, body) => {
      answers.push(body);
      server.finishRun(session.sessionId);
    };
    expect(await runPiped([...run, "--approve", "always-ask"], "y\n")).toBe(0);
    expect(answers).toEqual([{ decision: "allow", id: "question-1" }]);
  });

  it("takes a question back when the subagent that asked is stopped, and answers nothing", async () => {
    let whileRunning = "";
    server.onTask = (session) => {
      const say = (event: Record<string, unknown>) =>
        server.emitServerEvent(session.sessionId, event);
      const origin = ["session-child"];
      say({
        type: "approval_request",
        toolCall: toolCall({ name: "exec_command", arguments: "{}", toolCallId: "c1" }),
        origin,
      });
      void (async () => {
        await vi.waitFor(() => expect(out()).toContain("[y/N]"));
        say({ type: "approval_closed", toolCallId: "c1", origin });
        await vi.waitFor(() => expect(out()).toMatch(/\[y\/N\] \n/)).catch(() => {});
        whileRunning = out();
        server.finishRun(session.sessionId);
      })();
      return [];
    };
    expect(await runPiped([...run, "--approve", "always-ask"])).toBe(0);
    expect(whileRunning).toMatch(/\[y\/N\] \n/);
    expect(out()).toContain(t.approveStopped());
    expect(decisions).toEqual([]);
    expect(out()).not.toMatch(/denied/i);
  });

  it("takes a question back when it is answered elsewhere, and shows what was decided there", async () => {
    const asks = server.onTask;
    server.onTask = (session, body) => {
      void (async () => {
        await vi.waitFor(() => expect(out()).toContain("[y/N]"));
        server.emit(session.sessionId, approvalDecision("deny", "c1"));
        await vi.waitFor(() => expect(out()).toContain(t.approvalDecision("deny"))).catch(() => {});
        server.finishRun(session.sessionId);
      })();
      return asks(session, body);
    };
    expect(await runPiped([...run, "--approve", "always-ask"])).toBe(0);
    expect(out()).toContain(`${t.approveElsewhere()}\n${t.approvalDecision("deny")}\n`);
    expect(out().split(t.approvalDecision("deny"))).toHaveLength(2);
    expect(decisions).toEqual([]);
  });

  it("says that a question was answered elsewhere when its call is asked about again", async () => {
    server.onTask = (session) => {
      const ask = (id: string) =>
        server.emitServerEvent(session.sessionId, {
          type: "approval_request",
          id,
          toolCall: toolCall({ name: "exec_command", arguments: "{}", toolCallId: "c1" }),
        });
      ask("question-1");
      void (async () => {
        await vi.waitFor(() => expect(out()).toContain("[y/N]"));
        ask("question-2");
        await vi.waitFor(() => expect(out().split("[y/N]")).toHaveLength(3)).catch(() => {});
        server.finishRun(session.sessionId);
      })();
      return [];
    };
    expect(await runPiped([...run, "--approve", "always-ask"])).toBe(0);
    expect(out()).toMatch(/\[y\/N\] \n.*Answered elsewhere\.[^]*\[y\/N\]/);
    expect(out()).not.toContain(t.approveStopped());
    expect(out()).not.toContain(t.approvalDecision("allow"));
    expect(decisions).toEqual([]);
  });

  it("asks once though a reconnect tells it of the question again", async () => {
    const asks = server.onTask;
    server.onTask = (session, body) => {
      asks(session, body);
      return asks(session, body);
    };
    expect(await runPiped([...run, "--approve", "always-ask"], "y\ny\n")).toBe(0);
    expect(decisions).toEqual(["allow"]);
    expect(out()).not.toContain(t.approveLate());
  });

  it.each([
    ["came too late", 404, () => t.approveLate()],
    ["was not taken", 409, () => t.approveNotTaken("Server error 409 (refused): say which one")],
    [
      "was not confirmed",
      502,
      () => t.approveUnconfirmed("Server error 502 (refused): say which one"),
    ],
  ])("shows no decision when the answer %s", async (_, status, said) => {
    server.onApproval = (session) => {
      server.finishRun(session.sessionId);
      return { status, code: "refused", message: "say which one" };
    };
    expect(await runPiped([...run, "--approve", "always-ask"], "y\n")).toBe(0);
    expect(out()).toContain(said());
    expect(out()).not.toContain(t.approvalDecision("allow"));
  });

  it("asks on stderr under --json, so that stdout holds the object alone", async () => {
    expect(await runPiped([...run, "--approve", "always-ask", "--json"], "y\n")).toBe(0);
    // The question, and before it the call it is about.
    const [shown, after] = err().split(t.approvePrompt("deny"));
    expect(after).toBeDefined();
    expect(shown).toContain("exec_command");
    expect(shown).toContain("cmd: rm x");
    expect(JSON.parse(out())).toMatchObject({ status: "completed" });
  });

  it("leaves at --timeout though its question has no answer: exit 3, the call undecided", async () => {
    const asks = server.onTask;
    server.onTask = (session, body) => {
      server.pendingApprovals = [{ type: "approval_request", toolCall: waitingCall }];
      return asks(session, body);
    };
    const argv = [...run, "--approve", "always-ask", "--timeout", "1", "--json"];
    expect(await runPiped(argv)).toBe(3);
    const session = [...server.sessions.values()][0]!;
    expect(decisions).toEqual([]);
    expect(session.aborts).toBe(0);
    expect(err()).toMatch(/\[y\/N\] \n.*waits for an approval/);
    expect(JSON.parse(out())).toMatchObject({
      status: "running",
      pendingApprovals: 1,
      error: { code: "approval_waiting", message: t.run.approvalWaits(answer(session.sessionId)) },
    });
  });

  it("asks nothing more once --timeout has passed, though an answer was still on its way", async () => {
    const asks = server.onTask;
    server.onTask = (session, body) => {
      asks(session, body);
      return asks(session, body);
    };
    let deliver = (): void => {};
    const passed = new Promise<void>((resolve) => (deliver = resolve));
    server.onApproval = async (_session, _callId, body) => {
      decisions.push(body?.decision);
      await passed;
    };
    setTimeout(deliver, 1500);
    expect(await runPiped([...run, "--approve", "always-ask", "--timeout", "1"], "y\n")).toBe(0);
    expect(decisions).toEqual(["allow"]);
    expect(out().split(t.approvePrompt("deny"))).toHaveLength(2);
  });

  it("ends with the run when somebody else answers its question", async () => {
    const asks = server.onTask;
    server.onTask = (session, body) => {
      setTimeout(() => server.finishRun(session.sessionId), 50);
      return asks(session, body);
    };
    expect(await runPiped([...run, "--approve", "always-ask"])).toBe(0);
    expect(decisions).toEqual([]);
  });

  it.each([
    ["run", [...run, "--approve", "always-ask", "--timeout", "30"]],
    ["session input", ["session", "input", "a99a0003", "-m", "clean up"]],
  ])(
    "%s ends with an error when the server goes away behind its question",
    async (_, argv) => {
      server.addSession({
        sessionId: "session-2026-08-25-10-00-00-a99a0003",
        approvalMode: "always-ask",
      });
      const asks = server.onTask;
      server.onTask = (session, body) => {
        setTimeout(() => server.vanish(), 50);
        return asks(session, body);
      };
      // `session input` asks on a terminal only.
      expect(await runPiped(argv, "", true)).toBe(1);
      expect(decisions).toEqual([]);
      expect(out()).toContain(t.approvePrompt());
      expect(err()).toContain(t.client.streamLost("fetch failed"));
      // An open question would hold the input, and the process with it.
      expect(denyActivePrompt()).toBe(false);
    },
    20_000,
  );

  it("takes nothing but a yes from an input that is no terminal", async () => {
    expect(await runPiped([...run, "--approve", "always-ask"], "\n")).toBe(0);
    expect(decisions).toEqual(["deny"]);
  });

  describe("a command-policy rule that asks under every mode", () => {
    const RULE = "gh-pr-merge";
    beforeEach(() => {
      server.pinnedApprovalMode = null;
      server.onTask = (session) => {
        server.emitServerEvent(session.sessionId, {
          type: "approval_request",
          toolCall: toolCall({ name: "exec_command", arguments: "{}", toolCallId: "c1" }),
          reason: { kind: "policy", rule: RULE },
        });
        return [];
      };
    });

    it.each([
      ["without --approve", run],
      ["with --approve allow-all", [...run, "--approve", "allow-all"]],
    ])("stops the run %s and names the rule, not --approve", async (_, argv) => {
      expect(await runPiped(argv, "y\n")).toBe(1);
      const said = t.run.approvalRule("exec_command", RULE);
      expect(err()).toContain(said);
      expect(said).toContain(RULE);
      expect(said).not.toContain("--approve");
      expect(decisions).toEqual(["deny"]);
    });

    it("stops `penguin session input` the same way", async () => {
      server.addSession({ sessionId: "session-2026-08-25-10-00-00-a99a0001" });
      expect(await runPiped(["session", "input", "a99a0001", "-m", "merge"])).toBe(1);
      expect(err()).toContain(t.run.approvalRule("exec_command", RULE));
    });
  });

  describe("in a run left on the server", () => {
    const LEFT = [["--background"], ["--timeout", "0"]];
    const creates = () =>
      server.requests.filter((r) => r.method === "POST" && r.path.endsWith("/sessions"));

    it.each(LEFT)("starts nothing with %s, and names --approve", async (...flags) => {
      for (const mode of ["always-ask", "read-only"]) {
        server.pinnedApprovalMode = mode;
        expect(await cli([...run, ...flags])).toBe(1);
        expect(err()).toContain(t.run.approvalUnseen(mode));
        expect(t.run.approvalUnseen(mode)).toContain("--approve");
      }
      expect(out()).toBe("");
      expect(server.sessions.size).toBe(0);
      expect(server.requests.filter((r) => r.path.endsWith("/tasks"))).toEqual([]);
    });

    it("prints the refusal under --json, and names a Session it could not take back", async () => {
      server.pinnedApprovalMode = "always-ask";
      expect(await cli([...run, "--background", "--json"])).toBe(1);
      const error = { code: "approval_no_terminal", message: t.run.approvalUnseen("always-ask") };
      expect(JSON.parse(out())).toEqual({ status: "aborted", text: "", error });
      expect(err()).not.toContain("session-");
      server.failSessionDeletes = true;
      expect(await cli([...run, "--background"])).toBe(1);
      expect(err()).toContain([...server.sessions.keys()][0]);
    });

    describe("in a Session that is there already", () => {
      const ID = "session-2026-08-25-10-00-00-a99a0002";
      const add = (over: Partial<Parameters<FakeServer["addSession"]>[0]> = {}) =>
        server.addSession({ sessionId: ID, approvalMode: "always-ask", archived: true, ...over });
      const send = [
        [...run, "--session", "a99a0002", "--background"],
        [...run, "--session", "a99a0002", "--timeout", "0"],
        ["session", "input", "a99a0002", "-m", "clean up", "--timeout", "0"],
      ];
      const sent = () => server.requests.filter((r) => r.path.endsWith("/tasks"));

      it.each(send)(
        "sends to one that asks, and says how to answer it: %s %s %s %s",
        async (...argv) => {
          add();
          expect(await cli([...argv, "--json"])).toBe(0);
          expect(sent()).toHaveLength(1);
          expect(err()).toContain(t.run.approvalMayWait("always-ask", answer(ID)));
          expect(JSON.parse(out())).toMatchObject({ sessionId: ID, mayWaitForApproval: true });
        },
      );

      it.each(send)(
        "exits 0 with a question already open, and counts it: %s %s %s %s",
        async (...argv) => {
          add({ approvalMode: "allow-all" });
          server.hangTasks = true;
          server.pendingApprovals = [{ type: "approval_request", toolCall: waitingCall }];
          expect(await cli([...argv, "--json"])).toBe(0);
          expect(err()).toContain(t.run.approvalWaits(answer(ID)));
          const said = JSON.parse(out()) as Record<string, unknown>;
          expect(said).toMatchObject({ sessionId: ID, pendingApprovals: 1 });
          expect(said).not.toHaveProperty("error");
        },
      );

      it.each([
        ["never asks", { approvalMode: "allow-all" }],
        ["is an organization's, whose calls are refused", { source: "company", client: "org" }],
      ])("sends without a word to one that %s", async (_which, over) => {
        add(over);
        expect(await cli([...send[2]!, "--json"])).toBe(0);
        expect(sent()).toHaveLength(1);
        expect(err()).toBe("");
        expect(JSON.parse(out())).toEqual({ sessionId: ID, status: "running" });
      });
    });

    it("starts nothing on a mode the calling Session handed down either", async () => {
      server.pinnedApprovalMode = null;
      const caller = server.addSession({
        sessionId: "session-2026-08-25-10-00-00-ca11e009",
        approvalMode: "always-ask",
      });
      process.env.PENGUIN_SESSION_ID = caller.sessionId;
      expect(await cli([...run, "--background"])).toBe(1);
      expect(err()).toContain(t.run.approvalUnseen("always-ask"));
      expect([...server.sessions.keys()]).toEqual([caller.sessionId]);
    });

    it("starts on a mode that never asks, or that --approve named", async () => {
      expect(await cli([...run, "--background", "--approve", "always-ask"])).toBe(0);
      server.pinnedApprovalMode = "deny-all";
      expect(await cli([...run, "--background"])).toBe(0);
      expect(creates()).toHaveLength(2);
      expect(server.sessions.size).toBe(2);
    });
  });

  describe("in `penguin session input`", () => {
    const input = ["session", "input", "a99a0001", "-m", "clean up"];
    const session = (status?: "running") =>
      server.addSession({
        sessionId: "session-2026-08-25-10-00-00-a99a0001",
        ...(status !== undefined ? { status } : {}),
      });

    it("stops the run the message started and names a way out", async () => {
      const s = session();
      const said = t.input.approvalNoTerminal("exec_command", "a99a0001");
      expect(await runPiped([...input, "--json"], "y\n")).toBe(1);
      expect(err()).toContain(said);
      expect(said).toContain("penguin run --session a99a0001 --approve");
      expect(s.aborts).toBe(1);
      expect(decisions).toEqual(["deny"]);
      expect(JSON.parse(out())).toEqual({
        sessionId: s.sessionId,
        status: "aborted",
        text: "",
        error: { code: "approval_no_terminal", message: said },
      });
    });

    it("leaves a run it only steered going, its call undecided", async () => {
      const s = session("running");
      const command = runPiped([...input, "--json"]);
      await vi.waitFor(() => expect(s.steers).toHaveLength(1));
      server.onTask(s, {});
      expect(await command).toBe(3);
      expect(s.aborts).toBe(0);
      expect(decisions).toEqual([]);
      expect(JSON.parse(out())).toEqual({
        sessionId: s.sessionId,
        status: "running",
        text: "",
        pendingApprovals: 1,
        error: {
          code: "approval_waiting",
          message: t.input.approvalLeft("exec_command", answer(s.sessionId)),
        },
      });
    });
  });
});

describe("caller-context defaults (PENGUIN_SESSION_ID inheritance)", () => {
  it("run inherits workspace/model/approve from the calling session and pins its thinking level on the new session", async () => {
    const caller = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-ca11e001",
      workspace: "/callers/workdir",
      modelId: "caller-model",
      provider: "caller-prov",
      approvalMode: "always-ask",
      thinkingLevel: "high",
    });
    process.env.PENGUIN_SESSION_ID = caller.sessionId;
    const code = await cli(["run", "-m", "child job"]);
    expect(code).toBe(0);
    const create = server.requests.find((r) => r.method === "POST" && r.path.endsWith("/sessions"));
    expect(create?.body).toMatchObject({
      workspace: "/callers/workdir",
      modelId: "caller-model",
      provider: "caller-prov",
      approvalMode: "always-ask",
      client: "cli",
    });
    const created = [...server.sessions.values()].find((x) => x.sessionId !== caller.sessionId)!;
    expect(created.patches).toContainEqual({ thinkingLevel: "high" });
  });

  it("an explicit flag overrides its own field only (the rest still inherit)", async () => {
    const caller = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-ca11e002",
      workspace: "/callers/workdir",
      modelId: "caller-model",
      provider: "caller-prov",
      approvalMode: "always-ask",
      thinkingLevel: "high",
    });
    process.env.PENGUIN_SESSION_ID = caller.sessionId;
    const code = await cli(["run", "-m", "x", "--workspace", "/elsewhere", "--thinking", "low"]);
    expect(code).toBe(0);
    const create = server.requests.find((r) => r.method === "POST" && r.path.endsWith("/sessions"));
    expect(create?.body).toMatchObject({
      // The flag wins over the caller; the value is path.resolve'd against the CLI's cwd
      // (drive-letter absolute on Windows), so compare the same resolution.
      workspace: path.resolve("/elsewhere"),
      modelId: "caller-model", // still inherited
      provider: "caller-prov",
      approvalMode: "always-ask",
    });
    const created = [...server.sessions.values()].find((x) => x.sessionId !== caller.sessionId)!;
    expect(created.patches).toContainEqual({ thinkingLevel: "low" }); // flag wins
  });

  it("a failed caller lookup warns (dim, stderr) and falls back to the plain defaults", async () => {
    process.env.PENGUIN_SESSION_ID = "session-2026-08-25-10-00-00-deadc0de"; // unknown to the server
    const code = await cli(["run", "-m", "x"]);
    expect(code).toBe(0);
    expect(stderr.join("")).toContain("session-2026-08-25-10-00-00-deadc0de");
    const create = server.requests.find((r) => r.method === "POST" && r.path.endsWith("/sessions"));
    expect(create?.body?.workspace).toBe(process.cwd()); // plain default
    expect(create?.body?.modelId).toBeUndefined(); // project default applies
    expect(create?.body?.approvalMode).toBeUndefined();
  });

  it("a caller whose mode cannot be read is taken as one that asks, unless --approve says otherwise", async () => {
    const caller = server.addSession({ approvalMode: "always-ask" });
    process.env.PENGUIN_SESSION_ID = caller.sessionId;
    server.failSessionReads = true;
    const createdModes = () =>
      server.requests
        .filter((r) => r.method === "POST" && r.path.endsWith("/sessions"))
        .map((r) => r.body?.approvalMode);
    expect(await cli(["run", "-m", "x"])).toBe(0);
    expect(createdModes()).toEqual(["always-ask"]);
    expect(stderr.join("")).toContain(caller.sessionId);
    expect(await cli(["run", "-m", "x", "--approve", "allow-all"])).toBe(0);
    expect(createdModes()).toEqual(["always-ask", "allow-all"]);
  });

  it("outside an agent (no PENGUIN_SESSION_ID) nothing changes", async () => {
    await cli(["run", "-m", "x"]);
    const create = server.requests.find((r) => r.method === "POST" && r.path.endsWith("/sessions"));
    expect(create?.body?.workspace).toBe(process.cwd());
    expect(create?.body?.modelId).toBeUndefined();
    expect(create?.body?.approvalMode).toBeUndefined();
  });
});

describe("--timeout soft yield", () => {
  it("run detaches at expiry with the still-running note, exit 0, no abort", async () => {
    server.hangTasks = true;
    server.onTask = () => streamedText("partial answer");
    const code = await cli(["run", "-m", "slow job", "--timeout", "1"]);
    expect(code).toBe(0);
    const session = [...server.sessions.values()][0]!;
    expect(session.aborts).toBe(0); // detach, never abort
    expect(out()).toContain("partial answer"); // what streamed before expiry rendered
    expect(out()).toContain("still running");
  });

  it("run --json reports status running with the collected text", async () => {
    server.hangTasks = true;
    server.onTask = () => streamedText("early text");
    const code = await cli(["run", "-m", "slow job", "--timeout", "1", "--json"]);
    expect(code).toBe(0);
    const parsed = JSON.parse(out()) as { sessionId: string; status: string; text: string };
    expect(parsed.status).toBe("running");
    expect(parsed.text).toBe("early text");
  });

  it("run --timeout 0 returns right after the POST with the still-running shape", async () => {
    server.hangTasks = true;
    const code = await cli(["run", "-m", "fire and check later", "--timeout", "0", "--json"]);
    expect(code).toBe(0);
    const session = [...server.sessions.values()][0]!;
    expect(session.tasks).toHaveLength(1);
    expect(JSON.parse(out())).toEqual({ sessionId: session.sessionId, status: "running" });
    expect(server.requests.some((r) => r.path.endsWith("/stream"))).toBe(false);
  });

  it("rejects --timeout with --background, and junk durations", async () => {
    expect(await cli(["run", "-m", "x", "--background", "--timeout", "5s"])).toBe(1);
    expect(stderr.join("")).toContain("--background");
    stderr.length = 0;
    expect(await cli(["run", "-m", "x", "--timeout", "5d"])).toBe(1);
    expect(stderr.join("")).toContain("5d");
    expect(server.sessions.size).toBe(0); // validated before anything touches the server
  });

  it("session input -m detaches at expiry the same way", async () => {
    server.hangTasks = true;
    const idle = server.addSession({ sessionId: "session-2026-08-25-10-00-00-51ee0001" });
    const code = await cli(["session", "input", "51ee0001", "-m", "go", "--timeout", "1"]);
    expect(code).toBe(0);
    expect(idle.tasks).toHaveLength(1);
    expect(idle.aborts).toBe(0);
    expect(out()).toContain("still running");
  });

  it("exits 3 at expiry when a question is open, and says so with 0 when one may come", async () => {
    const ID = "session-2026-08-25-10-00-00-51ee0002";
    server.hangTasks = true;
    const s = server.addSession({ sessionId: ID, approvalMode: "always-ask", archived: true });
    const run = ["run", "--session", "51ee0002", "-m", "go", "--timeout", "1", "--json"];
    expect(await cli(run)).toBe(0);
    expect(stderr.join("")).toContain(t.run.approvalMayWait("always-ask", answer(ID)));
    expect(JSON.parse(out())).toMatchObject({ status: "running", mayWaitForApproval: true });

    server.pendingApprovals = [{ type: "approval_request", toolCall: waitingCall }];
    for (const command of [run, ["session", "input", "51ee0002", ...run.slice(3)]]) {
      Object.assign(s, { status: "idle", approvalMode: "allow-all" });
      stdout.length = stderr.length = 0;
      expect(await cli(command)).toBe(3);
      expect(stderr.join("")).toContain(t.run.approvalWaits(answer(ID)));
      expect(JSON.parse(out())).toMatchObject({
        status: "running",
        pendingApprovals: 1,
        error: { code: "approval_waiting" },
      });
    }
  });

  it("session log -f stops following at expiry, exit 0", async () => {
    server.history = [assistantText("old line")];
    const s = server.addSession({ sessionId: "session-2026-08-25-10-00-00-10f00001" });
    const code = await cli(["session", "log", s.sessionId, "-f", "--timeout", "1"]);
    expect(code).toBe(0);
    expect(out()).toContain("old line");
    const bad = await cli(["session", "log", s.sessionId, "--timeout", "1"]); // no -f: nothing waits
    expect(bad).toBe(1);
  });
});

describe("penguin session input (bare poll form)", () => {
  it("idle: prints the most recent complete assistant text (skipping user/nested messages)", async () => {
    server.history = [
      assistantText("first answer"),
      { timestamp: "t", type: "model_msg", payload: { type: "text", role: "user", text: "q2" } },
      assistantText("nested"),
      assistantText("final answer"),
    ];
    // Mark the third entry as a subagent-expanded message: it must be skipped.
    (server.history[2] as { origin?: string[] }).origin = ["session-child"];
    const s = server.addSession({ sessionId: "session-2026-08-25-10-00-00-b0110001" });
    const code = await cli(["session", "input", "b0110001"]);
    expect(code).toBe(0);
    expect(out().trim()).toBe("final answer");
    expect(s.tasks).toHaveLength(0); // nothing queued
    expect(s.steers).toHaveLength(0); // nothing steered
  });

  it("skips a compaction's summary, finished or still being written", async () => {
    const summarize = { mode: "summarize", reason: "context" } as const;
    server.history = [
      assistantText("the real answer"),
      compactionBegin({ ...summarize, context: 9000, turns: 3 }),
      assistantText("the summary"),
      compactionEnd({ ...summarize, status: "completed" }),
      compactionBegin({ ...summarize, context: 9000, turns: 4 }),
      assistantText("a summary still being written"),
    ];
    server.addSession({ sessionId: "session-2026-08-25-10-00-00-b0110009" });

    expect(await cli(["session", "input", "b0110009"])).toBe(0);

    expect(out().trim()).toBe("the real answer");
  });

  describe("after a run that did not complete", () => {
    const summarize = { mode: "summarize", reason: "manual" } as const;
    const ID = "session-2026-08-25-10-00-00-b0110010";
    const answered = [taskBegin(), requestBegin(), assistantText("the answer"), taskEnd()];
    const failed = [
      taskBegin(),
      requestBegin(),
      requestEnd("fatal", { errorCode: "auth", errorMessage: "401 bad key" }),
      taskEnd(),
    ];
    const poll = async (history: unknown[], ...args: string[]) => {
      server.history = history;
      if (!server.sessions.has(ID)) server.addSession({ sessionId: ID });
      stdout.length = 0;
      stderr.length = 0;
      return cli(["session", "input", "b0110010", ...args]);
    };

    it("names the failure and exits 1, the last answer still printed", async () => {
      expect(await poll([...answered, ...failed])).toBe(1);
      expect(out().trim()).toBe("the answer");
      expect(stderr.join("")).toContain(t.input.lastRunFailed("401 bad key"));

      expect(await poll([...answered, ...failed], "--json")).toBe(1);
      expect(JSON.parse(out())).toEqual({
        sessionId: ID,
        status: "idle",
        text: "the answer",
        lastRun: "failed",
        error: { code: "auth", message: "401 bad key" },
      });
    });

    it.each([
      ["a person stopped", [abortEvent("user_abort"), taskEnd()], "user_abort", "aborted by user"],
      [
        "a restart cut off, with no end of its own",
        [abortEvent("server_shutdown")],
        "server_shutdown",
        "server restarted",
      ],
    ])("says so of one that %s", async (_which, end, code, words) => {
      expect(await poll([...answered, taskBegin(), requestBegin(), ...end], "--json")).toBe(1);
      expect(JSON.parse(out())).toMatchObject({
        text: "the answer",
        lastRun: "aborted",
        error: { code },
      });
      expect(stderr.join("")).toContain(t.input.lastRunStopped(words));
    });

    it.each([
      ["the run after it completed", [...failed, ...answered], "completed"],
      [
        "only a compaction after the run failed",
        [
          ...answered,
          compactionBegin({ ...summarize, context: 9000, turns: 3 }),
          compactionEnd({ ...summarize, status: "fatal", errorMessage: "no room" }),
        ],
        "completed",
      ],
      [
        "the history has no Task records",
        [assistantText("old"), abortEvent("user_abort")],
        undefined,
      ],
    ])("exits 0 when %s", async (_which, history, lastRun) => {
      expect(await poll(history, "--json")).toBe(0);
      const said = JSON.parse(out()) as { lastRun?: string; error?: unknown };
      expect(said.lastRun).toBe(lastRun);
      expect(said.error).toBeUndefined();
      expect(stderr.join("")).toBe("");
    });

    describe("while the disk refuses some of its records", () => {
      const unsaved = { reason: "disk_full", since: "2026-12-23T10:00:00.000Z" };
      const cannotTell = {
        sessionId: ID,
        status: "idle",
        text: "the answer",
        error: { code: "session_unsaved", message: t.input.unsaved("disk_full") },
      };

      it.each([
        ["half of the last run is in the history", [...answered, taskBegin(), requestBegin()]],
        ["the history ends with the run before", answered],
      ])("says that it can't tell, and exits 1, when %s", async (_which, history) => {
        server.addSession({ sessionId: ID, unsaved });
        expect(await poll(history, "--json")).toBe(1);
        expect(JSON.parse(out())).toEqual(cannotTell);
        expect(stderr.join("")).toBe(`${t.error(cannotTell.error.message)}\n`);

        expect(await poll(history)).toBe(1);
        expect(out().trim()).toBe("the answer");

        delete server.sessions.get(ID)!.unsaved;
        expect(await poll([...answered, ...answered], "--json")).toBe(0);
        expect(JSON.parse(out())).toMatchObject({ lastRun: "completed" });
      });

      it("says so too when that began in the run it waited for", async () => {
        const session = server.addSession({ sessionId: ID, status: "running" });
        const waiting = poll(answered, "--json");
        await vi.waitFor(() => expect(server.watching(ID)).toBe(1), { timeout: 10_000 });
        session.unsaved = unsaved;
        server.finishRun(ID);
        expect(await waiting).toBe(1);
        expect(JSON.parse(out())).toEqual(cannotTell);
      });
    });

    describe("whose last run has no end", () => {
      const open = [...answered, taskBegin(), requestBegin()];
      /** Polls while `change` happens as the history is read for the `nth` time. */
      const pollDuring = async (nth: number, change: () => void) => {
        let reads = 0;
        server.beforeHistoryRead = () => {
          reads += 1;
          if (reads === nth) change();
        };
        try {
          return { code: await poll(open, "--json"), said: JSON.parse(out()) as unknown };
        } finally {
          server.beforeHistoryRead = null;
          server.sessions.get(ID)!.status = "idle";
        }
      };

      it("says that it failed when the Session stays idle, as after a crash", async () => {
        expect(await poll(open, "--json")).toBe(1);
        expect(JSON.parse(out())).toEqual({
          sessionId: ID,
          status: "idle",
          text: "the answer",
          lastRun: "failed",
          error: { code: "internal", message: "The run did not reach its end." },
        });
        expect(stderr.join("")).toContain(t.input.lastRunFailed("The run did not reach its end."));
      });

      it("says nothing of one that has just begun", async () => {
        const running = () => {
          server.sessions.get(ID)!.status = "running";
        };
        expect(await pollDuring(1, running)).toEqual({
          code: 0,
          said: { sessionId: ID, status: "idle", text: "the answer" },
        });
        expect(stderr.join("")).toBe("");
      });

      it("says nothing of one that began between the two readings", async () => {
        const next = () => {
          server.history = [...open, taskEnd(), taskBegin()];
        };
        expect(await pollDuring(2, next)).toEqual({
          code: 0,
          said: { sessionId: ID, status: "idle", text: "the answer" },
        });
      });

      it("tells the end, and the answer, of one that ended while it was read", async () => {
        const ended = () => {
          server.history = [...open, assistantText("done"), requestEnd("completed"), taskEnd()];
        };
        expect(await pollDuring(2, ended)).toEqual({
          code: 0,
          said: { sessionId: ID, status: "idle", text: "done", lastRun: "completed" },
        });
      });
    });
  });

  it("running + --timeout: waits out the window, then prints the latest text plus the still-running note", async () => {
    server.history = [assistantText("latest so far")];
    server.addSession({ sessionId: "session-2026-08-25-10-00-00-b0110002", status: "running" });
    const code = await cli(["session", "input", "b0110002", "--timeout", "1"]);
    expect(code).toBe(0);
    expect(out()).toContain("latest so far");
    expect(out()).toContain("still running");
  });

  it("running + --timeout --json reports status running with the snapshot", async () => {
    server.history = [assistantText("snapshot")];
    server.addSession({ sessionId: "session-2026-08-25-10-00-00-b0110003", status: "running" });
    const code = await cli(["session", "input", "b0110003", "--timeout", "1", "--json"]);
    expect(code).toBe(0);
    const parsed = JSON.parse(out()) as { status: string; text: string };
    expect(parsed.status).toBe("running");
    expect(parsed.text).toBe("snapshot");
  });

  it("no reply yet prints the dim placeholder; --json carries an empty text", async () => {
    server.history = [];
    server.addSession({ sessionId: "session-2026-08-25-10-00-00-b0110004" });
    let code = await cli(["session", "input", "b0110004"]);
    expect(code).toBe(0);
    expect(out()).toContain(t.input.noReplyYet());
    stdout.length = 0;
    code = await cli(["session", "input", "b0110004", "--json"]);
    expect(code).toBe(0);
    expect(JSON.parse(out())).toMatchObject({ status: "idle", text: "" });
  });

  it("poll with --timeout 0 snapshots a running session immediately (no subscription)", async () => {
    server.history = [assistantText("instant snapshot")];
    server.addSession({ sessionId: "session-2026-08-25-10-00-00-b0110005", status: "running" });
    const code = await cli(["session", "input", "b0110005", "--timeout", "0"]);
    expect(code).toBe(0);
    expect(out()).toContain("instant snapshot");
    expect(out()).toContain("still running");
    expect(server.requests.some((r) => r.path.endsWith("/stream"))).toBe(false);
  });

  it("says at once that the run it polls waits for an approval, and exits 3 if it still does", async () => {
    const waits = t.run.approvalWaits(answer("session-2026-08-25-10-00-00-b0110006"));
    server.addSession({
      sessionId: "session-2026-08-25-10-00-00-b0110006",
      status: "running",
      source: "subagent",
    });
    server.pendingApprovals = [{ type: "approval_request", toolCall: waitingCall }];
    // A poll that takes its snapshot at once has not waited.
    for (const [timeout, code] of [
      ["0", 0],
      ["1", 3],
    ] as const) {
      expect(await cli(["session", "input", "b0110006", "--timeout", timeout, "--json"])).toBe(
        code,
      );
      // Once, though it is said before the wait and holds after it.
      expect(stderr.join("").split(waits)).toHaveLength(2);
      const said = JSON.parse(out()) as { error?: { code: string } };
      expect(said).toMatchObject({ status: "running", pendingApprovals: 1 });
      expect(said.error?.code).toBe(code === 3 ? "approval_waiting" : undefined);
      stdout.length = stderr.length = 0;
    }
    // Answered while the poll waits: nothing is held at the end.
    const command = cli(["session", "input", "b0110006", "--timeout", "1", "--json"]);
    await vi.waitFor(() => expect(stderr.join("")).toContain(waits));
    server.pendingApprovals = [];
    expect(await command).toBe(0);
    expect(JSON.parse(out())).not.toHaveProperty("pendingApprovals");
    stdout.length = stderr.length = 0;
    expect(await cli(["session", "input", "b0110006", "--timeout", "0", "--json"])).toBe(0);
    expect(stderr.join("")).toBe("");
    expect(JSON.parse(out())).not.toHaveProperty("pendingApprovals");
  });

  it("says so when the question comes while it waits, and waits on for the answer", async () => {
    server.history = [assistantText("the answer")];
    const s = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-b0110007",
      status: "running",
    });
    const command = cli(["session", "input", "b0110007", "--json"]);
    await vi.waitFor(() =>
      expect(server.requests.some((r) => r.path.endsWith("/stream"))).toBe(true),
    );
    server.emitServerEvent(s.sessionId, { type: "approval_request", toolCall: waitingCall });
    await vi.waitFor(() =>
      expect(stderr.join("")).toContain(t.run.approvalWaits(answer(s.sessionId))),
    );
    expect(out()).toBe("");
    server.finishRun(s.sessionId);
    expect(await command).toBe(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: s.sessionId,
      status: "idle",
      text: "the answer",
    });
  });
});

describe("session log / input without a session id (the agent's most recent)", () => {
  /** Two sessions of the same agent, the second one newer. */
  function twoSessions(): { older: string; newer: string } {
    const older = "session-2026-08-24-09-00-00-1a7e0001";
    const newer = "session-2026-08-25-10-00-00-1a7e0002";
    server.addSession({ sessionId: older, createdAt: "2026-08-24T09:00:00.000Z" });
    server.addSession({ sessionId: newer, createdAt: "2026-08-25T10:00:00.000Z" });
    return { older, newer };
  }

  it("log renders the newest session and names it in a dim stderr note", async () => {
    server.history = [assistantText("what happened last")];
    const { newer } = twoSessions();
    const code = await cli(["session", "log"]);
    expect(code).toBe(0);
    expect(out()).toContain("what happened last");
    // The note goes to stderr, so stdout stays exactly what the command renders.
    expect(stderr.join("")).toContain(t.client.latestSession(newer));
    expect(out()).not.toContain(newer);
  });

  it("bare input polls the newest session's last answer, queueing nothing", async () => {
    server.history = [assistantText("the last thing I said")];
    const { newer } = twoSessions();
    const code = await cli(["session", "input"]);
    expect(code).toBe(0);
    expect(out().trim()).toBe("the last thing I said");
    expect(stderr.join("")).toContain(t.client.latestSession(newer));
    const session = server.sessions.get(newer)!;
    expect(session.tasks).toHaveLength(0);
    expect(session.steers).toHaveLength(0);
  });

  it("--json stays parseable: the note never lands on stdout", async () => {
    server.history = [assistantText("snapshot")];
    const { newer } = twoSessions();
    const code = await cli(["session", "input", "--json"]);
    expect(code).toBe(0);
    expect(JSON.parse(out())).toMatchObject({ sessionId: newer, status: "idle" });
  });

  it("--agent-id picks whose most recent session it is", async () => {
    twoSessions();
    server.agents.push({
      agentId: "helper",
      name: "Helper",
      description: "",
      sessionCount: 0,
      activeSessionCount: 0,
      sessionActivity: [],
    });
    const helperSession = server.addSession({
      sessionId: "session-2026-08-20-08-00-00-be1f0001",
      agentId: "helper",
      createdAt: "2026-08-20T08:00:00.000Z",
    });
    const code = await cli(["session", "log", "--agent-id", "helper"]);
    expect(code).toBe(0);
    expect(stderr.join("")).toContain(t.client.latestSession(helperSession.sessionId));
  });

  it("an explicit session id still wins over the default", async () => {
    server.history = [assistantText("history")];
    const { older } = twoSessions();
    const code = await cli(["session", "log", "1a7e0001"]);
    expect(code).toBe(0);
    expect(stderr.join("")).not.toContain("[latest]");
    expect(server.requests.some((r) => r.path === `/api/sessions/${older}/messages`)).toBe(true);
  });

  it("no sessions at all: one line pointing at run/chat, non-zero exit, no commander noise", async () => {
    for (const argv of [
      ["session", "log"],
      ["session", "input"],
    ]) {
      stderr.length = 0;
      const code = await cli(argv);
      expect(code).toBe(1);
      const errText = stderr.join("");
      expect(errText).toContain(t.client.noSessionsYet("default_agent", "default_project"));
      expect(errText).toContain("penguin chat");
      expect(errText).not.toContain("missing required argument");
      expect(errText).not.toContain("    at "); // no stack trace
    }
  });
});

describe("penguin session ls --days", () => {
  it("keeps sessions last active within the trailing calendar window (today = day 1) and combines with -a", async () => {
    const now = new Date();
    const at = (daysAgo: number) =>
      new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, 12).toISOString();
    server.addSession({
      sessionId: "session-2026-08-25-10-00-00-da150001",
      lastActiveAt: at(0), // today
    });
    server.addSession({
      sessionId: "session-2026-08-25-10-00-00-da150002",
      lastActiveAt: at(1), // yesterday: inside --days 2
    });
    server.addSession({
      sessionId: "session-2026-08-25-10-00-00-da150003",
      lastActiveAt: at(2), // two days back: outside --days 2, inside --days 3
    });
    server.addSession({
      sessionId: "session-2026-08-25-10-00-00-da150004",
      lastActiveAt: at(1),
      archived: true, // only visible with -a
    });

    await cli(["session", "ls", "--days", "2"]);
    expect(out()).toContain("da150001");
    expect(out()).toContain("da150002");
    expect(out()).not.toContain("da150003");
    expect(out()).not.toContain("da150004");

    stdout.length = 0;
    await cli(["session", "ls", "--days", "2", "-a", "--json"]);
    const ids = (JSON.parse(out()) as Array<{ sessionId: string }>).map((r) => r.sessionId);
    expect(ids.some((id) => id.endsWith("da150004"))).toBe(true);
    expect(ids.some((id) => id.endsWith("da150003"))).toBe(false);

    stdout.length = 0;
    await cli(["session", "ls", "--days", "3"]);
    expect(out()).toContain("da150003");

    expect(await cli(["session", "ls", "--days", "0"])).toBe(1);
    expect(await cli(["session", "ls", "--days", "x"])).toBe(1);
  });
});

describe("penguin schedule add/update/rm (validated writer over the API)", () => {
  it("add posts the full definition, ENABLED by default (the deliberate divergence); --disabled opts out", async () => {
    const code = await cli([
      "schedule",
      "add",
      "daily-report",
      "--prompt",
      "summarize the day",
      "--start-at",
      "2026-08-27T09:00:00.000Z",
      "--period",
      "1d",
      "--session-id",
      "session-2026-08-25-10-00-00-dead0001",
    ]);
    expect(code).toBe(0);
    const create = server.requests.find(
      (r) => r.method === "POST" && r.path.endsWith("/schedules"),
    );
    expect(create?.body).toMatchObject({
      name: "daily-report",
      enabled: true,
      prompt: "summarize the day",
      startAt: "2026-08-27T09:00:00.000Z",
      period: "1d",
      sessionId: "session-2026-08-25-10-00-00-dead0001",
    });
    expect(out()).toContain("daily-report");

    stdout.length = 0;
    const disabled = await cli([
      "schedule",
      "add",
      "paused-task",
      "--prompt",
      "p",
      "--start-at",
      "2026-08-27T09:00:00.000Z",
      "--disabled",
    ]);
    expect(disabled).toBe(0);
    expect(server.scheduleItems.get("paused-task")).toMatchObject({ enabled: false });
  });

  it("--start-at now resolves to the current instant before the request", async () => {
    const before = Date.now();
    await cli(["schedule", "add", "one-shot", "--prompt", "p", "--start-at", "now"]);
    const stored = server.scheduleItems.get("one-shot") as { startAt: string };
    const ms = Date.parse(stored.startAt);
    expect(ms).toBeGreaterThanOrEqual(before - 1000);
    expect(ms).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it("target is --session-id XOR the new-session form; the model pair stays both-or-neither", async () => {
    let code = await cli([
      "schedule",
      "add",
      "bad-target",
      "--prompt",
      "p",
      "--start-at",
      "now",
      "--session-id",
      "session-x",
      "--workspace",
      "/w",
    ]);
    expect(code).toBe(1);
    expect(stderr.join("")).toContain("--session-id");
    stderr.length = 0;
    code = await cli([
      "schedule",
      "add",
      "bad-pair",
      "--prompt",
      "p",
      "--start-at",
      "now",
      "--model-id",
      "m",
    ]);
    expect(code).toBe(1);
    expect(server.scheduleItems.has("bad-target")).toBe(false);
    expect(server.scheduleItems.has("bad-pair")).toBe(false);
  });

  it("update is read-modify-write: unspecified fields keep stored values; --disable flips; switching target clears the other kind", async () => {
    await cli([
      "schedule",
      "add",
      "evolving",
      "--prompt",
      "original prompt",
      "--start-at",
      "2026-08-27T09:00:00.000Z",
      "--period",
      "1d",
      "--workspace",
      "/stored/ws",
      "--model-id",
      "m1",
      "--provider",
      "p1",
    ]);
    stdout.length = 0;
    // Change the period only: prompt/startAt/workspace/model survive.
    let code = await cli(["schedule", "update", "evolving", "--period", "12h", "--disable"]);
    expect(code).toBe(0);
    expect(server.scheduleItems.get("evolving")).toMatchObject({
      prompt: "original prompt",
      startAt: "2026-08-27T09:00:00.000Z",
      period: "12h",
      workspace: "/stored/ws",
      modelId: "m1",
      provider: "p1",
      enabled: false,
    });
    // Switch to a bound session: the new-session fields are cleared, --enable flips back.
    code = await cli([
      "schedule",
      "update",
      "evolving",
      "--session-id",
      "session-2026-08-25-10-00-00-dead0002",
      "--enable",
    ]);
    expect(code).toBe(0);
    const after = server.scheduleItems.get("evolving") as Record<string, unknown>;
    expect(after.sessionId).toBe("session-2026-08-25-10-00-00-dead0002");
    expect(after.enabled).toBe(true);
    expect(after.workspace).toBeUndefined();
    expect(after.modelId).toBeUndefined();
    // --enable with --disable is refused.
    expect(await cli(["schedule", "update", "evolving", "--enable", "--disable"])).toBe(1);
  });

  it("rm deletes without prompting; API errors surface verbatim", async () => {
    await cli(["schedule", "add", "doomed", "--prompt", "p", "--start-at", "now"]);
    stdout.length = 0;
    const code = await cli(["schedule", "rm", "doomed"]);
    expect(code).toBe(0);
    expect(server.scheduleItems.has("doomed")).toBe(false);
    expect(out()).toContain("doomed");
    // A second rm surfaces the server's 404 verbatim.
    stderr.length = 0;
    expect(await cli(["schedule", "rm", "doomed"])).toBe(1);
    expect(stderr.join("")).toContain("schedule_not_found");
  });
});

describe("refusals that name the fix", () => {
  it("a server that refuses a request with no credential names PENGUIN_API_TOKEN and the token file looked for", async () => {
    server.refuseAnonymous = true;
    expect(await cli(["session", "ls"])).toBe(1);
    const said = stderr.join("");
    expect(said).toContain("PENGUIN_API_TOKEN");
    expect(said).toContain(apiTokenPath(process.env.PENGUIN_HOME!));
  });

  it("schedule add with --session-id and a new-session flag is refused before any request, naming both", async () => {
    const add = ["schedule", "add", "daily", "--prompt", "p", "--start-at", "now"];
    expect(await cli([...add, "--session-id", "s1", "--workspace", "/w"])).toBe(1);
    expect(stderr.join("")).toContain("--session-id");
    expect(stderr.join("")).toContain("--workspace");
    expect(server.requests).toHaveLength(0);
  });

  it("schedule update with --enable and --disable is refused before any request, naming both", async () => {
    expect(await cli(["schedule", "update", "daily", "--enable", "--disable"])).toBe(1);
    expect(stderr.join("")).toContain("--enable");
    expect(stderr.join("")).toContain("--disable");
    expect(server.requests).toHaveLength(0);
  });

  it("session log --timeout without -f is refused before any request, naming -f/--follow", async () => {
    expect(await cli(["session", "log", "--timeout", "5s"])).toBe(1);
    expect(stderr.join("")).toContain("--follow");
    expect(server.requests).toHaveLength(0);
  });
});

describe("approval prompts under --json and non-interactive EOF stdin", () => {
  /** Replaces `process.stdin` for the duration of `fn` with a `PassThrough` stream. */
  async function withStdin<T>(fn: (stdin: PassThrough) => Promise<T>): Promise<T> {
    const stdin = new PassThrough();
    const realStdin = process.stdin;
    Object.defineProperty(process, "stdin", { value: stdin, configurable: true });
    try {
      return await fn(stdin);
    } finally {
      Object.defineProperty(process, "stdin", { value: realStdin, configurable: true });
    }
  }

  /** Drives two sequential `approval_request` events on one turn and finishes once both are answered. */
  function driveTwoApprovals(): Array<{ id: string; decision: unknown }> {
    const decisions: Array<{ id: string; decision: unknown }> = [];
    server.hangTasks = true;
    server.onTask = (session) => {
      server.emitServerEvent(session.sessionId, {
        type: "approval_request",
        toolCall: toolCall({ name: "exec_command", arguments: '{"cmd":"rm a"}', toolCallId: "c1" }),
      });
      return [];
    };
    server.onApproval = (session, toolCallId, body) => {
      decisions.push({ id: toolCallId, decision: body?.decision });
      if (toolCallId === "c1") {
        server.emitServerEvent(session.sessionId, {
          type: "approval_request",
          toolCall: toolCall({
            name: "exec_command",
            arguments: '{"cmd":"rm b"}',
            toolCallId: "c2",
          }),
        });
      } else {
        server.finishRun(session.sessionId, [assistantText("finished after denials")]);
      }
    };
    return decisions;
  }

  it("run --json on EOF stdin denies repeated approval requests without hanging and keeps stdout valid JSON", async () => {
    const decisions = driveTwoApprovals();
    await withStdin(async (stdin) => {
      stdin.end();
      const code = await cli(["run", "-m", "try tools", "--approve", "always-ask", "--json"]);
      expect(code).toBe(0);
    });
    expect(decisions).toEqual([
      { id: "c1", decision: "deny" },
      { id: "c2", decision: "deny" },
    ]);
    const parsed = JSON.parse(out()) as { sessionId: string; status: string; text: string };
    expect(parsed.status).toBe("completed");
    expect(parsed.text).toBe("finished after denials");
    expect(out()).not.toContain(t.approvePrompt("deny"));
    expect(err()).toContain(t.approvePrompt("deny"));
  });

  it("non-json run writes the approval prompt to stdout and sends the typed decision", async () => {
    const decisions: Array<{ id: string; decision: unknown }> = [];
    server.hangTasks = true;
    server.onTask = (session) => {
      server.emitServerEvent(session.sessionId, {
        type: "approval_request",
        toolCall: toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId: "c1" }),
      });
      return [];
    };
    server.onApproval = (session, toolCallId, body) => {
      decisions.push({ id: toolCallId, decision: body?.decision });
      server.finishRun(session.sessionId, [assistantText("approved")]);
    };
    await withStdin(async (stdin) => {
      stdin.end("y\n");
      const code = await cli(["run", "-m", "list files", "--approve", "always-ask"]);
      expect(code).toBe(0);
    });
    expect(decisions).toEqual([{ id: "c1", decision: "allow" }]);
    expect(out()).toContain(t.approvePrompt("deny"));
    expect(err()).not.toContain(t.approvePrompt("deny"));
  });
});
