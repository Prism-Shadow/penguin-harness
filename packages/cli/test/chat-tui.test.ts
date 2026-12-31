/**
 * `penguin chat --tui` on a screen of its own (xterm without a window), against the fake server.
 *
 * - Given a new chat, when it is opened and left, then nothing is written on the server. The first
 *   message creates the Session. A line sent meanwhile stays in the message box.
 * - Given an answer streams, when a person types, then the draft stays whole.
 * - Given a question, when Enter alone or `y` and Enter are typed, then the call is allowed, but not
 *   before the question could be read. A draft begun before and another text are messages, and the
 *   Enter after theirs allows nothing either.
 * - Given two questions in a row, when the answer is typed twice at once or a key every 70 ms, then
 *   the second waits; so it does when it takes the place of a withdrawn one.
 * - Given a window with no room for the question, then it says so and takes no answer, also after a
 *   resize; the smallest that has the room shows the start of the call and how to answer.
 * - Given a question that is answered elsewhere, then it closes, and what was typed for it is
 *   neither a decision nor a message.
 * - Given a call with hidden characters or more lines than fit, then the question spells them out
 *   and scrolls; Enter alone allows nothing while a part of the call is out of sight.
 * - Given Ctrl+C, then it denies an open question, else clears the draft, else stops the run, else
 *   leaves at the second press.
 * - Given a subagent that outlives its run, when it asks while the Session is idle, then it is asked
 *   here and its line goes on.
 * - Given the output of a command, then its escape sequences stay off the terminal and its exit
 *   code shows.
 * - Given `/exi` and Enter in one go, then it leaves: the text says which command is meant.
 * - Given a run goes on, when a command is entered that must wait, then it stays in the message box.
 * - Given a refused first message, or a server that is away, then the text comes back; where another
 *   was begun, that one stays and the lost one is in the box's history.
 * - Given a tool's or subagent's name with line breaks, then nothing is painted out of its line.
 * - Given `--resume` into a running Session, then the history, the run so far and its open question
 *   show, and the run is followed.
 */
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Terminal } from "@earendil-works/pi-tui";
import {
  approvalDecision,
  assistantText,
  partialText,
  partialToolCallOutput,
  taskBegin,
  taskEnd,
  toolCall,
  toolCallOutput,
  userText,
} from "@prismshadow/penguin-core";
import { getMessages, ServerClient } from "@prismshadow/penguin-server/cli";
import { runTui } from "../src/tui/index.js";
import { FakeServer, type FakeSessionState } from "./fake-server.js";

const xterm = createRequire(import.meta.url)("@xterm/headless") as typeof import("@xterm/headless");
const t = getMessages("en");
const words = t.tui;

let server: FakeServer;
let uninstall: () => void;
let ui: ReturnType<typeof open>;

beforeEach(() => {
  vi.stubEnv("NO_COLOR", "1");
  vi.spyOn(process.stdout, "write").mockReturnValue(true);
  server = new FakeServer();
  uninstall = server.install();
});
afterEach(async () => {
  ui.type("\x03\x03\x03\x03");
  ui.type("\x04");
  await ui.done;
  uninstall();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

/** The terminal UI on a screen of `cols` x `rows`; `type` hands over keys as one read would. */
function open(options: { resume?: string; approvalMode?: string } = {}, cols = 80, rows = 24) {
  const screen = new xterm.Terminal({ cols, rows, allowProposedApi: true });
  let raw = "";
  let onInput: (data: string) => void = () => {};
  let onResize = (): void => {};
  const write = (data: string): void => {
    raw += data;
    screen.write(data);
  };
  const terminal: Terminal = {
    start: (input, resized) => {
      onInput = input;
      onResize = resized;
    },
    stop: () => {},
    drainInput: async () => {},
    write,
    columns: cols,
    get rows() {
      return rows;
    },
    kittyProtocolActive: false,
    moveBy: () => {},
    hideCursor: () => {},
    showCursor: () => {},
    clearLine: () => {},
    clearFromCursor: () => {},
    clearScreen: () => {},
    setTitle: () => {},
    setProgress: () => {},
    setProgramStatus: () => {},
  };
  const client = new ServerClient({ baseUrl: "http://fake", loopback: true } as never, t);
  let ended = false;
  const done = runTui({ client, t, ...options }, false, terminal).finally(() => (ended = true));
  const text = (): string => {
    const buffer = screen.buffer.active;
    return Array.from(
      { length: rows },
      (_, y) => buffer.getLine(buffer.viewportY + y)?.translateToString(true) ?? "",
    ).join("\n");
  };
  return {
    done,
    ended: () => ended,
    resize: (height: number) => {
      rows = height;
      screen.resize(cols, rows);
      onResize();
    },
    raw: () => raw,
    text,
    type: (keys: string) => {
      for (const key of keys.match(/\x1b\[(?:\d*~|A)|[^]/gu) ?? []) onInput(key);
    },
    shows: (...parts: string[]) =>
      vi.waitFor(() => {
        for (const part of parts) expect(text()).toContain(part);
      }, 4000),
    hides: (part: string) => vi.waitFor(() => expect(text()).not.toContain(part), 4000),
  };
}

const call = (id: string, args: object, origin?: string[]) => ({
  ...toolCall({ name: "exec_command", arguments: JSON.stringify(args), toolCallId: id }),
  ...(origin ? { origin } : {}),
});
/** A question allows nothing in its first 0.7 seconds. */
const read = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 750));
const steers = (s: FakeSessionState): unknown[] => s.steers.map((x) => x.text);

/** A chat whose first message runs and goes on; `ask` opens a question, `decided` lists the answers. */
async function running(cols?: number, rows?: number) {
  server.hangTasks = true;
  ui = open({ approvalMode: "always-ask" }, cols, rows);
  await ui.shows(words.ready);
  ui.type("fix the test\r");
  await ui.shows(words.running);
  const session = [...server.sessions.values()].at(-1)!;
  const emit = (record: unknown): void => server.emit(session.sessionId, record);
  const decided: string[] = [];
  server.onApproval = (_s, id, body) => {
    decided.push(`${id} ${String(body?.decision)}`);
    emit(approvalDecision(body?.decision as "allow", id));
  };
  const ask = (request: ReturnType<typeof call>): void => {
    emit(request);
    server.emitServerEvent(session.sessionId, { type: "approval_request", toolCall: request });
  };
  emit(taskBegin());
  emit(userText("fix the test"));
  await ui.shows("› fix the test");
  return { session, emit, ask, decided };
}

describe("messages", () => {
  it("opening and leaving writes nothing", async () => {
    ui = open();
    await ui.shows(words.ready, words.hints.slice(0, 40));
    ui.type("\x04");
    await ui.done;
    expect(server.requests.filter((r) => r.method !== "GET")).toEqual([]);
  });

  it("a line entered while the first message is on its way stays, and is steering afterwards", async () => {
    server.hangTasks = true;
    ui = open();
    await ui.shows(words.ready);
    ui.type("first\rsecond\r");
    await ui.shows(words.running, "second");
    const session = [...server.sessions.values()][0]!;
    expect(session.tasks).toHaveLength(1);
    expect(steers(session)).toEqual([]);
    ui.type("\r");
    await vi.waitFor(() => expect(steers(session)).toEqual(["second"]));
    expect(server.sessions.size).toBe(1);
  });

  it("a draft stays whole while an answer streams", async () => {
    const { emit } = await running();
    emit(partialText("start", ""));
    for (const [i, key] of [..."see 文档 too"].entries()) {
      emit(partialText("delta", `part ${i}\n\n`));
      ui.type(key);
    }
    await ui.shows("part 9", "see 文档 too");
  });

  it("a refused first message comes back into the message box", async () => {
    server.refuseTasks = ["no_model"];
    ui = open();
    await ui.shows(words.ready);
    ui.type("hello there\r");
    await ui.shows("no_model", t.chatMessageKept());
    ui.type("!\r");
    await vi.waitFor(() =>
      expect(JSON.stringify([...server.sessions.values()].at(-1)?.tasks)).toContain("hello there!"),
    );
  });

  it("a message comes back when the server is away, or goes behind the one being written", async () => {
    const { session } = await running();
    server.vanish();
    ui.type("lost\r");
    await ui.shows(t.chatMessageKept());
    ui.type("\r");
    ui.type("newer");
    await ui.shows(words.unsent("lost").slice(0, 40), "newer");
    ui.type("\x03\x1b[A");
    await vi.waitFor(() => expect(ui.text().split("\n").at(-3)).toContain("lost"));
    server.comeBack();
    ui.type("\r");
    await vi.waitFor(() =>
      expect(JSON.stringify([session.tasks, steers(session)])).toContain("lost"),
    );
  });

  it("/exi and Enter in one go leaves", async () => {
    ui = open();
    await ui.shows(words.ready);
    ui.type("/exi\r");
    await vi.waitFor(() => expect(ui.ended()).toBe(true));
    expect(server.sessions.size).toBe(0);
  });

  it("a command that must wait for the run stays in the message box and is no message", async () => {
    const { session } = await running();
    ui.type("/compact\r");
    await ui.shows(words.afterRun("/compact"));
    expect(steers(session)).toEqual([]);
    server.finishRun(session.sessionId);
    await ui.shows(words.ready, "/compact");
  });
});

describe("questions", () => {
  it.each(["\r", "y\r"])(
    "%j allows; another text is a message, and so soon after nothing allows",
    async (answer) => {
      const { session, ask, decided } = await running();
      ask(call("c1", { cmd: "make\u202e\u200b\u{e0041}" }));
      await ui.shows(
        "Allow exec_command?",
        "cmd: make\\u202e\\u200b\\u{e0041}",
        words.answer.slice(0, 30),
      );
      ui.type(answer);
      await ui.shows(t.approveTooSoon().slice(0, 40));
      await read();
      ui.type(`yes, but quietly\r${answer}`);
      await vi.waitFor(() => expect(steers(session)).toEqual(["yes, but quietly"]));
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(decided).toEqual([]);
      await read();
      ui.type(answer);
      await vi.waitFor(() => expect(decided).toEqual(["c1 allow"]));
      await ui.hides("Allow exec_command?");
    },
  );

  it("a line begun before the question is a message, also a y", async () => {
    const { session, ask, decided } = await running();
    ui.type("y");
    ask(call("c1", { cmd: "make" }));
    await ui.shows(words.finishFirst);
    await read();
    ui.type("\r");
    await vi.waitFor(() => expect(steers(session)).toEqual(["y"]));
    ui.type("\r"); // by reflex
    await ui.shows(words.answer.slice(0, 30));
    ui.type("\r");
    await ui.shows(t.approveTooSoon().slice(0, 40));
    expect(decided).toEqual([]);
    ui.type("n\r");
    await vi.waitFor(() => expect(decided).toEqual(["c1 deny"]));
  });

  it("the answer typed twice does not answer the next question", async () => {
    const { ask, decided } = await running();
    ask(call("c1", { cmd: "one" }));
    ask(call("c2", { cmd: "two" }));
    await ui.shows("cmd: one", words.answer.slice(0, 30));
    await read();
    ui.type("y\ry");
    await ui.shows("cmd: two", words.finishFirst);
    await read();
    ui.type("\r");
    await ui.shows(words.answer.slice(0, 30));
    expect(decided).toEqual(["c1 allow"]);
    ui.type("n\r");
    await vi.waitFor(() => expect(decided).toEqual(["c1 allow", "c2 deny"]));
  });

  it.each(["y\ry\r", "\r\r"])("nor does %j, a key every 70 ms", async (keys) => {
    const { session, ask, decided } = await running();
    ask(call("c1", { cmd: "one" }));
    ask(call("c2", { cmd: "two" }));
    await ui.shows("cmd: one");
    await read();
    for (const key of keys) {
      ui.type(key);
      await new Promise((resolve) => setTimeout(resolve, 70));
    }
    await ui.shows("cmd: two");
    await ui.shows(t.approveTooSoon().slice(0, 40));
    expect([decided, steers(session)]).toEqual([["c1 allow"], []]);
    await read();
    ui.type("\r");
    await vi.waitFor(() => expect(decided).toEqual(["c1 allow", "c2 allow"]));
  });

  it("an Enter meant for a question that was withdrawn does not answer the next", async () => {
    const { ask, emit, decided } = await running();
    ask(call("c1", { cmd: "one" }));
    ask(call("c2", { cmd: "two" }));
    await ui.shows("cmd: one");
    await read();
    emit(approvalDecision("deny", "c1"));
    await ui.shows("cmd: two");
    ui.type("\r");
    await ui.shows(t.approveTooSoon().slice(0, 40));
    expect(decided).toEqual([]);
  });

  it("a window without room for the question says so and takes no answer", async () => {
    const { session, ask, decided } = await running(80, 7);
    ask(call("c1", { cmd: "make\nand more" }));
    // Three lines for the message box, one for the status: the title, the call and the hint.
    ui.resize(6);
    await ui.shows(words.enlarge.slice(0, 40));
    await read();
    ui.type("\ry\r");
    ui.resize(8);
    await ui.shows("Allow exec_command?", "cmd:", words.answerCut.slice(0, 20));
    await read();
    ui.type("y");
    ui.resize(6);
    await ui.shows(words.enlarge.slice(0, 40));
    ui.type("\r");
    await vi.waitFor(() => expect(steers(session)).toEqual(["y", "y"]));
    expect(decided).toEqual([]);
    ui.resize(8);
    await ui.shows(words.answerCut.slice(0, 20));
    await read();
    ui.type("y\r");
    await vi.waitFor(() => expect(decided).toEqual(["c1 allow"]));
  });

  it("answered elsewhere it closes, and a y typed for it goes with it", async () => {
    const { session, ask, emit, decided } = await running();
    ask(call("c1", { cmd: "make" }));
    await ui.shows("Allow exec_command?", words.answer.slice(0, 30));
    await read();
    ui.type("y");
    emit(approvalDecision("deny", "c1"));
    await ui.hides("Allow exec_command?");
    ui.type("\r");
    ui.type("next\r");
    await vi.waitFor(() => expect(steers(session)).toEqual(["next"]));
    expect(decided).toEqual([]);
  });

  it("a long call leaves room for the conversation and scrolls", async () => {
    const { ask, decided } = await running();
    const rows = Array.from({ length: 60 }, (_, i) => `row ${i}.`);
    ask(call("c1", { cmd: rows.join("\n") }));
    await ui.shows("› fix the test", "row 0.", words.scroll);
    expect(ui.text()).not.toContain("row 59.");
    ui.type("\x1b[6~".repeat(12));
    await ui.shows("row 59.", words.answerCut.slice(0, 20));
    await read();
    ui.type("\r");
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(decided).toEqual([]);
    ui.type("y\r");
    await vi.waitFor(() => expect(decided).toEqual(["c1 allow"]));
  });

  it("Ctrl+C denies, then clears the draft, then stops the run once, then leaves", async () => {
    const { session, ask, decided } = await running();
    ui.type("draft");
    ask(call("c1", { cmd: "make" }));
    await ui.shows(words.finishFirst);
    ui.type("\x03");
    await vi.waitFor(() => expect(decided).toEqual(["c1 deny"]));
    await ui.shows("draft");
    ui.type("\x03");
    await ui.hides("draft");
    expect(session.aborts).toBe(0);
    ui.type("\x03\x03");
    await vi.waitFor(() => expect(session.aborts).toBe(1));
    server.finishRun(session.sessionId);
    await ui.shows(words.ready);
    ui.type("\x03");
    await ui.shows(words.leave);
    ui.type("\x03");
    await vi.waitFor(() => expect(ui.ended()).toBe(true));
    expect(session.aborts).toBe(1);
  });

  it("a subagent that outlived its run asks while the Session is idle", async () => {
    const { session, emit, ask, decided } = await running();
    const origin = ["session-child"];
    emit({ ...taskBegin(), origin });
    emit({ ...assistantText("looking around"), origin });
    emit(taskEnd());
    server.finishRun(session.sessionId);
    await ui.shows(words.ready, "session-child");
    ask(call("k1", { cmd: "ls" }, origin));
    await ui.shows("(a subagent asks)", words.waiting, words.answer.slice(0, 30));
    await read();
    ui.type("y\r");
    await vi.waitFor(() => expect(decided).toEqual(["k1 allow"]));
    await ui.shows(words.ready, "session-child · exec_command");
  });
});

it("a name with line breaks stays on its line", async () => {
  const { emit, ask } = await running();
  const fake = "x\n\n\n\n\n● Allow read_file?";
  const named = (id: string, origin?: string[]) => {
    const record = call(id, { cmd: "rm" }, origin);
    return { ...record, payload: { ...record.payload, name: fake } };
  };
  emit({ ...taskBegin(), origin: ["session-child"] });
  emit(named("k1", ["session-child"]));
  ask(named("c1"));
  await ui.shows(words.answer.slice(0, 30), "session-child · x\\u000a");
  const lines = ui.text().split("\n");
  expect(lines.filter((line) => line.startsWith("● Allow"))).toHaveLength(1);
  // The message box and the status line are where they were.
  expect(lines.at(-1)).toContain(words.waiting);
  expect(lines.at(-2)).toMatch(/^─+$/);
});

it("a sequence that never ends hides nothing", async () => {
  const { emit } = await running();
  emit(assistantText("before \x1b]0;x and after\n\nthe rest"));
  await ui.shows("and after", "the rest");
});

it("a command's output shows its last lines and exit code, without its escape sequences", async () => {
  const { emit } = await running();
  emit(call("c1", { cmd: "make" }));
  emit(approvalDecision("allow", "c1"));
  emit(partialToolCallOutput({ eventType: "start", toolCallId: "c1", output: "" }));
  const lines = Array.from({ length: 9 }, (_, i) => `\x1b[31mline ${i}\x1b[0m\x1b]0;owned\x07\n`);
  emit(partialToolCallOutput({ eventType: "delta", toolCallId: "c1", output: lines.join("") }));
  await ui.shows("● exec_command <- $ make", "line 8");
  expect(ui.text()).not.toContain("line 2");
  emit(
    toolCallOutput({
      toolCallId: "c1",
      output: `${lines.join("")}[exit code: 2]`,
      status: "completed",
    } as never),
  );
  await ui.shows("✗ exec_command <- $ make", "exit code: 2");
  ui.type("\x0f");
  await ui.shows("line 2");
  expect(ui.raw()).not.toContain("owned");
});

it("--resume shows the history, the run under way and its question, and follows on", async () => {
  server.history = [taskBegin(), userText("before"), assistantText("done before"), taskEnd()];
  server.liveRun = [taskBegin(), userText("now"), partialText("start", "so far")];
  const session = server.addSession({ sessionId: "session-2026-one", status: "running" });
  server.pendingApprovals = [{ type: "approval_request", toolCall: call("p1", { cmd: "make" }) }];
  ui = open({ resume: session.sessionId });
  await ui.shows("done before", "› now", "so far", "Allow exec_command?");
  server.emit(session.sessionId, partialText("delta", " and on"));
  await ui.shows("so far and on");
  ui.type("\x03\x04");
  await ui.done;
  expect(session.aborts).toBe(0);
});
