/**
 * chat: runs the chat did not start. Drives the real REPL against the in-process fake server,
 * whose running Session stays running until the test ends its run.
 *
 * - Given a Session whose Task is still running (the terminal that started it was closed), when
 *   `chat --resume` comes to it, then the chat shows the history, the run so far and the rest of
 *   it, and gives the prompt back once the run ends; nothing is refused.
 * - Given a resumed running Task, when a line is typed, then it steers the Task.
 * - Given a narrow terminal, editing a steering message shows its localized prompt before
 *   submission, preserves cursor edits, and keeps streamed output out of the draft.
 * - Given an unfinished steering draft, an approval answer and more typing in the same input
 *   chunk leave the draft editable after the decision.
 * - Given a draft across goal rounds, the round announcement redraws it before more input.
 * - Given a previous entry in readline history, Ctrl-P recalls it under the steering prompt.
 * - Given a second draft already being edited, the first submission’s confirmation waits for the edit.
 * - Given an unfinished steering draft, ending the run relabels it as ordinary input and
 *   Enter submits the draft as the next Task.
 * - Given a resumed running Task, when Ctrl-C is pressed, then the Task is stopped.
 * - Given a resumed running Task, when `/exit` is typed, then the chat leaves and the Task goes
 *   on.
 * - Given a resumed Task waiting on an approval, then the question is asked in the chat and the
 *   answer goes back to the server.
 * - Given an open question whose request failed, also after a reconnect asked it again, then the
 *   question closes unanswered and the retry's call is asked about instead.
 * - Given an open question, when another client stops the run or answers it, then it closes.
 * - Given an answer on its way when the connection breaks, when the server asks again, then the
 *   question is asked once more if the answer was lost, and not if it arrived.
 * - Given the stream published part of the run before the history was read, then each piece is
 *   shown once.
 * - Given a resumed Session in the middle of a compaction, then the summary being written stays
 *   off the screen.
 * - Given the server holds only the run's newest records, then the chat says how many it does
 *   not show.
 * - Given an older server, then the chat says to upgrade it and still follows the run.
 * - Given the chat waits at its prompt, when another surface starts a run, then the chat shows
 *   it, its input included, and prompts again once it ends.
 * - Given another surface's run under way, when a message is sent, then it steers that run.
 * - Given the Session compacts, when a message is sent, then it waits for the compaction.
 */
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";
import {
  abortEvent,
  approvalDecision,
  assistantText,
  compactionBegin,
  compactionEnd,
  hookEvent,
  partialText,
  requestBegin,
  requestEnd,
  taskBegin,
  taskEnd,
  toolCall,
  userSteeringText,
  userText,
} from "@prismshadow/penguin-core";
import { registerChatCommand } from "../src/commands/chat.js";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { FakeServer, type FakeSessionState } from "./fake-server.js";

const t = getMessages("en");
const SESSION_ID = "session-2026-11-06-13-09-04-cec67b17";

let server: FakeServer;
let uninstall: () => void;

beforeEach(() => {
  server = new FakeServer();
  uninstall = server.install();
});
afterEach(() => {
  uninstall();
  vi.restoreAllMocks();
});

interface Chat {
  /** Writes to the chat's stdin. */
  type(text: string): void;
  /** Everything the chat has printed so far. */
  printed(): string;
  /** Resolves once the chat has printed `text` after everything it had printed when called. */
  next(text: string): () => Promise<void>;
  /** Resolves when the chat has exited. */
  done: Promise<unknown>;
}

/** Starts `penguin chat` with `argv`; on a terminal (raw mode, keystrokes) when `tty` is set, else over a pipe. */
function startChat(argv: string[], tty = false, language: "en" | "zh" = "en"): Chat {
  const stdin = new PassThrough() as PassThrough & {
    isTTY?: boolean;
    setRawMode?: (mode: boolean) => unknown;
  };
  const outputProps = Object.getOwnPropertyDescriptors(process.stdout);
  if (tty) {
    Object.defineProperty(process.stdout, "columns", { value: 12, configurable: true });
    Object.defineProperty(process.stdout, "isTTY", { value: true, configurable: true });
    stdin.isTTY = true;
    stdin.setRawMode = () => stdin;
  }
  const realStdin = process.stdin;
  Object.defineProperty(process, "stdin", { value: stdin, configurable: true });
  let printed = "";
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    printed += String(chunk);
    return true;
  });
  const program = new Command();
  program.exitOverride();
  registerChatCommand(program.command("chat"), getMessages(language));
  const done = program.parseAsync(["node", "penguin", "chat", ...argv]).finally(() => {
    Object.defineProperty(process, "stdin", { value: realStdin, configurable: true });
    if (tty) {
      for (const key of ["columns", "isTTY"] as const) {
        if (outputProps[key]) Object.defineProperty(process.stdout, key, outputProps[key]);
        else Reflect.deleteProperty(process.stdout, key);
      }
    }
  });
  return {
    type: (text) => stdin.write(text),
    printed: () => printed,
    next: (text) => {
      const from = printed.length;
      return () => vi.waitFor(() => expect(printed.slice(from)).toContain(text));
    },
    done,
  };
}

/** The conversation before the run: one question answered. */
const EARLIER = [taskBegin(), userText("first question"), assistantText("first answer"), taskEnd()];

/**
 * A Session left running by a terminal that is gone: the server holds the run so far (its
 * Task opened, its input, `run`), and its history ends before it.
 */
function runningSession(
  run: unknown[] = [],
  status: "running" | "compacting" = "running",
): FakeSessionState {
  server.history = EARLIER;
  server.liveRun =
    status === "running" ? [taskBegin(), userText("fix the failing test"), ...run] : run;
  return server.addSession({ sessionId: SESSION_ID, status });
}

/** Ends the Session's run the way the server does: the stream reports idle. */
function endRun(session: FakeSessionState): void {
  session.status = "idle";
  server.emitServerEvent(session.sessionId, { type: "task_state", state: "idle" });
}

/** Ends the run, waits for the prompt the chat gives back, and quits. */
async function endAndExit(chat: Chat, session: FakeSessionState, enter = "\n"): Promise<void> {
  const prompt = chat.next("> ");
  endRun(session);
  await prompt();
  chat.type(`/exit${enter}`);
  await chat.done;
}

/** Resumes `SESSION_ID` (by its fragment) and waits until the chat says it follows the run under way. */
async function resumeRunning(tty = false): Promise<Chat> {
  const chat = startChat(["--resume", "cec67b17"], tty);
  await vi.waitFor(() => expect(chat.printed()).toContain(t.chatFollowingResumed()));
  return chat;
}

const steerTexts = (s: FakeSessionState): string[] => s.steers.map((b) => String(b.text));
const taskTexts = (s: FakeSessionState): string[] =>
  s.tasks.map((b) => (b.input as Array<{ text: string }>)[0]!.text);
const occurrences = (text: string, part: string): number => text.split(part).length - 1;

describe("chat --resume on a Session that is still running", () => {
  it("shows the history, the run so far and the rest of it, and prompts once the run ends", async () => {
    const session = runningSession([partialText("start", "The test fails because")]);
    const chat = await resumeRunning();
    await vi.waitFor(() => expect(chat.printed()).toContain("The test fails because"));
    expect(chat.printed()).toContain("first answer");
    expect(chat.printed()).toContain("> fix the failing test");

    server.emit(SESSION_ID, partialText("delta", " the fixture is stale."));
    server.emit(SESSION_ID, partialText("stop"));
    server.emit(SESSION_ID, assistantText("The test fails because the fixture is stale."));
    await vi.waitFor(() =>
      expect(chat.printed()).toContain("The test fails because the fixture is stale."),
    );
    expect(chat.printed().endsWith("> ")).toBe(false); // no prompt while the run goes on
    await endAndExit(chat, session);

    expect(occurrences(chat.printed(), "the fixture is stale.")).toBe(1);
    expect(session.tasks).toEqual([]);
    expect(chat.printed()).not.toContain("task_in_progress");
    expect(chat.printed()).toContain(`penguin chat --resume ${SESSION_ID}`);
  });

  it("sends a line typed meanwhile to the Task as steering", async () => {
    const session = runningSession();
    const chat = await resumeRunning();
    chat.type("also check the docs\n");
    await vi.waitFor(() => expect(steerTexts(session)).toEqual(["also check the docs"]));
    await vi.waitFor(() => expect(chat.printed()).toContain(t.steerQueued("also check the docs")));
    await endAndExit(chat, session);
    expect(session.tasks).toEqual([]);
  });

  it.each([
    ["en", "> Steer "],
    ["zh", "> 插话 "],
  ] as const)(
    "labels the editable steering line in %s and sends cursor edits without its label",
    async (lang, prompt) => {
      const session = runningSession([partialText("start", "Checking the source")]);
      const chat = startChat(["--resume", "cec67b17"], true, lang);
      await vi.waitFor(() => expect(chat.printed()).toContain("Checking the source"));
      expect(chat.printed()).not.toContain(prompt);
      chat.type("also check doc");
      expect(chat.printed()).toContain(prompt);
      server.emit(SESSION_ID, partialText("delta", " before release"));
      chat.type("\x1b[D\x1b[D\x1b[Dthe \x05s\r"); // three Lefts, insert, End, append and submit
      await vi.waitFor(() => expect(steerTexts(session)).toEqual(["also check the docs"]));
      server.emit(SESSION_ID, partialText("stop"));
      await vi.waitFor(() => expect(chat.printed()).toContain(" before release"));
      await endAndExit(chat, session, "\r");
      expect(session.tasks).toEqual([]);
    },
  );

  it("restores an active draft after an approval submitted in the same chunk as more typing", async () => {
    const session = runningSession();
    const chat = await resumeRunning(true);
    chat.type("unfinished");
    const question = chat.next(t.approvePrompt());
    server.emitServerEvent(SESSION_ID, {
      type: "approval_request",
      toolCall: toolCall({
        name: "exec_command",
        arguments: '{"cmd":"ls"}',
        toolCallId: "approval",
      }),
    });
    await question();
    chat.type("n\r draft");
    await vi.waitFor(() => expect(chat.printed()).toContain("[denied]"));
    expect(chat.printed().slice(chat.printed().lastIndexOf("[denied]"))).toContain(
      "> Steer unfinished draft",
    );
    chat.type("\r");
    await vi.waitFor(() => expect(steerTexts(session)).toEqual(["unfinished draft"]));
    await endAndExit(chat, session, "\r");
  });

  it("redraws the unfinished draft after a goal moves to its next round", async () => {
    server.hangTasks = true;
    server.onTask = () => [userText("first round", "harness")];
    const chat = startChat([], true);
    await vi.waitFor(() => expect(chat.printed()).toContain("> "));
    chat.type("/goal check the docs\r");
    await vi.waitFor(() => expect(chat.printed()).toContain(t.goalRound(1)));
    const [session] = server.sessions.values();
    chat.type("next edit");
    server.emit(
      session!.sessionId,
      hookEvent({ hook: "stop", name: "goal", decision: "continue" }),
    );
    server.emit(session!.sessionId, userText("next round", "harness"));
    await vi.waitFor(() => expect(chat.printed()).toContain(t.goalRound(2)));
    expect(chat.printed().slice(chat.printed().lastIndexOf(t.goalRound(2)))).toContain(
      "> Steer next edit",
    );
    chat.type("\r");
    await vi.waitFor(() => expect(steerTexts(session!)).toEqual(["next edit"]));
    chat.type("/exit\r");
    await chat.done;
  });

  it("shows the steering prompt when Ctrl-P recalls a message to edit", async () => {
    const session = runningSession();
    const chat = await resumeRunning(true);
    chat.type("check\r");
    await vi.waitFor(() => expect(chat.printed()).toContain(t.steerQueued("check")));
    const recalled = chat.next("> Steer check");
    chat.type("\x10");
    await recalled();
    chat.type(" again\r");
    await vi.waitFor(() => expect(steerTexts(session)).toEqual(["check", "check again"]));
    await endAndExit(chat, session, "\r");
  });

  it("keeps the previous submission’s confirmation out of a new steering draft", async () => {
    const session = runningSession();
    const chat = await resumeRunning(true);
    chat.type("first\rnext");
    await vi.waitFor(() => expect(steerTexts(session)).toEqual(["first"]));
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(chat.printed()).not.toContain(t.steerQueued("first"));
    chat.type(" draft\r");
    await vi.waitFor(() => expect(chat.printed()).toContain(t.steerQueued("first")));
    await vi.waitFor(() => expect(steerTexts(session)).toEqual(["first", "next draft"]));
    await endAndExit(chat, session, "\r");
  });

  it("keeps an unfinished steering draft and its cursor at the next idle prompt", async () => {
    const session = runningSession();
    const chat = await resumeRunning(true);
    chat.type("nextdraft\x1b[D\x1b[D\x1b[D\x1b[D\x1b[D");
    expect(chat.printed()).toContain("> Steer ");
    const idle = chat.next("> nextdraft");
    endRun(session);
    await idle();
    chat.type(" \r");
    await vi.waitFor(() => expect(taskTexts(session)).toEqual(["next draft"]));
    expect(session.steers).toEqual([]);
    chat.type("/exit\r");
    await chat.done;
  });

  it("stops the Task on Ctrl-C", async () => {
    const session = runningSession();
    const chat = await resumeRunning(true);
    chat.type("\x03");
    await vi.waitFor(() => expect(session.aborts).toBe(1));
    expect(chat.printed()).toContain(t.taskInterrupted());
    await endAndExit(chat, session, "\r");
  });

  it("leaves on /exit and the Task goes on", async () => {
    const session = runningSession();
    const chat = await resumeRunning();
    chat.type("/exit\n");
    await chat.done;

    expect(session.status).toBe("running");
    expect(session.aborts).toBe(0);
    expect(session.steers).toEqual([]);
    expect(chat.printed()).toContain(`penguin chat --resume ${SESSION_ID}`);
  });

  it("asks the approval the Task waits on and sends the answer back", async () => {
    const call = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"rm -rf dist"}',
      toolCallId: "c1",
    });
    const session = runningSession([call]);
    server.pendingApprovals = [{ type: "approval_request", toolCall: call }];
    const chat = startChat(["--resume", "cec67b17"]);
    await vi.waitFor(() => expect(chat.printed()).toContain(t.approvePrompt()));
    chat.type("n\n");
    await vi.waitFor(() =>
      expect(
        server.requests.find((r) => r.method === "POST" && r.path.endsWith("/approvals/c1"))?.body,
      ).toEqual({ decision: "deny" }),
    );
    await endAndExit(chat, session);
  });

  describe("a question nobody waits for any more", () => {
    const call = (id: string): ReturnType<typeof toolCall> =>
      toolCall({ name: "exec_command", arguments: '{"cmd":"rm -rf dist"}', toolCallId: id });
    const ask = (id: string): void =>
      server.emitServerEvent(SESSION_ID, { type: "approval_request", toolCall: call(id) });
    const answered = (): string[] =>
      server.requests
        .filter((r) => r.method === "POST" && r.path.includes("/approvals/"))
        .map((r) => r.path.split("/").at(-1)!);
    /** A chat on a running Session, asking about `c1`. */
    const askedAbout = async (): Promise<{ chat: Chat; session: FakeSessionState }> => {
      const session = runningSession([]);
      const chat = await resumeRunning();
      const asked = chat.next(t.approvePrompt());
      server.emit(SESSION_ID, call("c1"));
      ask("c1");
      await asked();
      return { chat, session };
    };

    it.each([
      ["whose request failed", () => {}],
      // The server sends every open question again on a reconnect.
      ["whose request failed after a reconnect", () => ask("c1")],
    ])("%s closes, gets no answer, and the retry's is asked", async (_which, meanwhile) => {
      const { chat, session } = await askedAbout();
      meanwhile();
      const second = chat.next(t.approvePrompt());
      server.emit(SESSION_ID, requestEnd("retryable", { errorCode: "network", attempt: 1 }));
      server.emit(SESSION_ID, requestBegin());
      server.emit(SESSION_ID, call("c2"));
      ask("c2");
      await second();
      chat.type("y\n");

      await vi.waitFor(() => expect(answered()).toEqual(["c2"]));
      expect(occurrences(chat.printed(), "[approved]")).toBe(1);
      expect(chat.printed()).not.toContain("[denied]");
      await endAndExit(chat, session);
    });

    it.each([
      ["stopped the run", [requestEnd("completed"), abortEvent(), taskEnd()]],
      ["answered it", [approvalDecision("allow", "c1")]],
    ])("closes when another client %s", async (_did, records) => {
      const { chat, session } = await askedAbout();
      for (const record of records) server.emit(SESSION_ID, record);
      // The prompt is back without a key pressed.
      await endAndExit(chat, session);
      expect(answered()).toEqual([]);
    });
  });

  describe("an answer on its way when the connection breaks and the server asks again", () => {
    const call = toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId: "c1" });
    const ask = (): void =>
      server.emitServerEvent(SESSION_ID, { type: "approval_request", toolCall: call });
    const arrived = (): number =>
      server.requests.filter((r) => r.method === "POST" && r.path.includes("/approvals/")).length;
    const lost = (): Promise<Response> => Promise.reject(new TypeError("fetch failed"));

    let fakeFetch: typeof fetch;
    beforeEach(() => {
      fakeFetch = globalThis.fetch;
    });
    afterEach(() => {
      globalThis.fetch = fakeFetch;
    });

    /** A chat whose first answer to `c1` is still being sent when the server asks again. */
    async function answeredOverABrokenConnection() {
      let deliver!: () => Promise<Response>;
      let end!: (response: Promise<Response>) => void;
      const sending = vi.fn();
      globalThis.fetch = async (input, init) => {
        if (!String(input).includes("/approvals/")) return fakeFetch(input, init);
        sending();
        if (sending.mock.calls.length > 1) return fakeFetch(input, init);
        deliver = () => fakeFetch(input, init);
        return new Promise<Response>((resolve) => (end = resolve));
      };
      const session = runningSession([]);
      const chat = await resumeRunning();
      const asked = chat.next(t.approvePrompt());
      server.emit(SESSION_ID, call);
      ask();
      await asked();
      chat.type("y\n");
      await vi.waitFor(() => expect(sending).toHaveBeenCalledOnce());
      ask();
      await shows(chat, "the stream is back");
      return { chat, session, deliver, end };
    }
    /** Resolves once the chat has read the stream up to here. */
    async function shows(chat: Chat, text: string): Promise<void> {
      server.emit(SESSION_ID, partialText("start", text));
      server.emit(SESSION_ID, partialText("stop"));
      await vi.waitFor(() => expect(chat.printed()).toContain(text));
    }

    it("is asked for again when it never arrived", async () => {
      const { chat, session, end } = await answeredOverABrokenConnection();
      const again = chat.next(t.approvePrompt());
      end(lost());
      await again();
      chat.type("y\n");
      await vi.waitFor(() => expect(arrived()).toBe(1));
      await endAndExit(chat, session);
    });

    it("is not asked for again when it arrived after all", async () => {
      const { chat, session, deliver, end } = await answeredOverABrokenConnection();
      end(deliver());
      await shows(chat, "the command runs");
      await endAndExit(chat, session);

      expect(occurrences(chat.printed(), t.approvePrompt())).toBe(1);
      expect(arrived()).toBe(1);
    });

    it("is not asked for again when it arrived and only the reply was lost", async () => {
      const { chat, session, deliver, end } = await answeredOverABrokenConnection();
      await deliver();
      server.emit(SESSION_ID, approvalDecision("allow", "c1"));
      await shows(chat, "the command runs");
      end(lost());
      await endAndExit(chat, session);

      expect(occurrences(chat.printed(), t.approvePrompt())).toBe(1);
      expect(arrived()).toBe(1);
    });
  });

  it("shows once what the stream published before the history was read", async () => {
    const steering = userText(userSteeringText("keep the old API"));
    // Published between the chat's subscription and its history read: the server's run form
    // holds both, the delta folded into its fragment's start.
    const session = runningSession([partialText("start", "Renaming the helper"), steering]);
    server.beforeHistoryRead = () => {
      server.emit(SESSION_ID, partialText("delta", " the helper"));
      server.emit(SESSION_ID, steering);
    };
    const chat = await resumeRunning();
    server.emit(SESSION_ID, partialText("delta", " now."));
    server.emit(SESSION_ID, partialText("stop"));
    await vi.waitFor(() => expect(chat.printed()).toContain("Renaming the helper now."));
    await endAndExit(chat, session);

    expect(chat.printed()).not.toContain("the helper the helper");
    expect(occurrences(chat.printed(), "keep the old API")).toBe(1);
  });

  it("keeps the summary a running compaction writes off the screen", async () => {
    const session = runningSession(
      [
        compactionBegin({ reason: "context", mode: "summarize", context: 150, turns: 3 }),
        partialText("start", "SUMMARY SO FAR"),
      ],
      "compacting",
    );
    const chat = await resumeRunning();
    server.emit(SESSION_ID, partialText("delta", " AND MORE"));
    server.emit(SESSION_ID, partialText("stop"));
    server.emit(
      SESSION_ID,
      compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
    );
    await endAndExit(chat, session);

    expect(chat.printed()).not.toContain("SUMMARY SO FAR");
    expect(chat.printed()).not.toContain("AND MORE");
  });

  it("says how many of the run's older records it does not show", async () => {
    const session = runningSession([partialText("start", "Still going")]);
    server.liveRunOmitted = 12;
    const chat = await resumeRunning();
    await vi.waitFor(() => expect(chat.printed()).toContain(t.chatRunOmitted(12)));
    await endAndExit(chat, session);
  });

  it("on an older server, says to upgrade it and still follows the run", async () => {
    server.legacyServer = true;
    // Such a server's history holds the run so far, and its live tail the open fragment.
    server.history = [...EARLIER, taskBegin(), userText("fix the failing test")];
    server.liveRun = [partialText("start", "Half")];
    const session = server.addSession({ sessionId: SESSION_ID, status: "running" });
    const chat = await resumeRunning();
    expect(chat.printed()).toContain(t.chatServerTooOld());
    expect(chat.printed()).toContain("> fix the failing test");
    server.emit(SESSION_ID, partialText("delta", " done."));
    server.emit(SESSION_ID, partialText("stop"));
    await vi.waitFor(() => expect(chat.printed()).toContain("Half done."));
    await endAndExit(chat, session);
  });
});

describe("chat: a run another surface starts", () => {
  /** Resumes the idle `SESSION_ID` and waits for its prompt. */
  async function resumeIdle(): Promise<{ chat: Chat; session: FakeSessionState }> {
    server.history = EARLIER;
    const session = server.addSession({ sessionId: SESSION_ID });
    const chat = startChat(["--resume", "cec67b17"]);
    await vi.waitFor(() => expect(chat.printed()).toContain("> "));
    return { chat, session };
  }

  /** The Web App starts a Task on the Session and streams its first words. */
  function startElsewhere(session: FakeSessionState): void {
    session.status = "running";
    server.emitServerEvent(SESSION_ID, { type: "task_state", state: "running" });
    server.emit(SESSION_ID, taskBegin());
    server.emit(SESSION_ID, userText("started in the browser"));
    server.emit(SESSION_ID, partialText("start", "Working"));
  }

  it("shows it, its input included, and prompts again once it ends", async () => {
    const { chat, session } = await resumeIdle();
    startElsewhere(session);
    server.emit(SESSION_ID, partialText("delta", " on it."));
    server.emit(SESSION_ID, partialText("stop"));
    await vi.waitFor(() => expect(chat.printed()).toContain("Working on it."));
    expect(chat.printed()).toContain("> started in the browser");

    // The chat's own message then runs as a Task of its own; its input, echoed by the run,
    // is the line typed, so it is not printed again.
    server.onTask = (_s, body) => [
      taskBegin(),
      userText((body.input as Array<{ text: string }>)[0]!.text),
      partialText("start", "the next answer"),
      partialText("stop"),
      assistantText("the next answer"),
    ];
    const prompt = chat.next("> ");
    endRun(session);
    await prompt();
    chat.type("next question\n");
    await vi.waitFor(() => expect(chat.printed()).toContain("the next answer"));
    chat.type("/exit\n");
    await chat.done;
    expect(taskTexts(session)).toEqual(["next question"]);
    expect(chat.printed()).not.toContain("> next question");
  });

  it("steers that run with a message sent while it is under way", async () => {
    const { chat, session } = await resumeIdle();
    startElsewhere(session);
    await vi.waitFor(() => expect(chat.printed()).toContain("Working"));
    chat.type("and add a test\n");
    await vi.waitFor(() => expect(steerTexts(session)).toEqual(["and add a test"]));
    await endAndExit(chat, session);

    expect(session.tasks).toEqual([]);
    expect(chat.printed()).not.toContain("task_in_progress");
  });

  it("queues a message sent while the Session compacts behind the compaction", async () => {
    const session = runningSession(
      [compactionBegin({ reason: "context", mode: "summarize", context: 150, turns: 3 })],
      "compacting",
    );
    const chat = await resumeRunning();
    chat.type("next question\n");
    await vi.waitFor(() =>
      expect(session.followUps.map((b) => (b.input as Array<{ text: string }>)[0]!.text)).toEqual([
        "next question",
      ]),
    );
    await vi.waitFor(() => expect(chat.printed()).toContain(t.messageQueued("next question")));
    await endAndExit(chat, session);
    expect(session.tasks).toEqual([]);
  });
});
