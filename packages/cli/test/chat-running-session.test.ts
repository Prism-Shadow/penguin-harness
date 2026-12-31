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
 * - Given a line begun before an approval opened, then its Enter sends it and never answers,
 *   whatever it reads by then; the question is asked after it, and Ctrl-C denies and keeps it.
 * - Given two approvals in a row, or one that takes the place of a withdrawn one, then the answer
 *   to the first does not answer the second; an Enter once it could be read does.
 * - Given an open approval, then y, n and Enter alone answer it: any other line or a paste goes to
 *   the Task as a message, and the question is asked again. From a pipe an empty line or its end
 *   denies.
 * - Given an open approval, when the run ends or the call is answered elsewhere, then the
 *   question closes and what is being typed stays; a subagent's question outlives the run.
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
 * - Given the server goes away while a run is followed, then the chat says so once, goes on with
 *   the run when the server is back, and prompts again if the run is over or the Session gone.
 * - Given a question is open when the server goes away, then no Enter answers it; it is asked again
 *   only when the server, back, still waits for it, with what was typed at it.
 * - Given the server is away, then Ctrl-C leaves the chat.
 * - Given the server was away while the chat waited at its prompt, then the next message is followed.
 */
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";
import {
  approvalDecision,
  assistantText,
  compactionBegin,
  compactionEnd,
  hookEvent,
  partialText,
  taskBegin,
  taskEnd,
  toolCall,
  userSteeringText,
  userText,
} from "@prismshadow/penguin-core";
import { registerChatCommand } from "../src/commands/chat.js";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { FakeServer, type FakeSessionState } from "./fake-server.js";

// The pauses between two tries, cut short.
const pause = vi.hoisted(() => ({ ms: 1 }));
vi.mock("node:timers/promises", async (original) => {
  const real = await original<typeof import("node:timers/promises")>();
  return {
    ...real,
    setTimeout: (_ms: number, ...rest: [unknown, object]) => real.setTimeout(pause.ms, ...rest),
  };
});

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
  pause.ms = 1;
  vi.restoreAllMocks();
});

interface Chat {
  /** Writes to the chat's stdin. */
  type(text: string): void;
  /** Ends its stdin. */
  end(): void;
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
    end: () => stdin.end(),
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
/** A question allows nothing before it could be read. */
const read = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 750));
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

  describe("an approval that opens in a terminal", () => {
    const decisions = (): unknown[] =>
      server.requests.filter((r) => r.path.endsWith("/approvals/c1")).map((r) => r.body);
    /** The approval request arrives; resolves once the chat has printed `shown`. */
    const requestApproval = async (chat: Chat, shown: string, origin?: string[]): Promise<void> => {
      const printed = chat.next(shown);
      server.emitServerEvent(SESSION_ID, {
        type: "approval_request",
        toolCall: {
          ...toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId: "c1" }),
          ...(origin ? { origin } : {}),
        },
      });
      await printed();
    };

    it.each([
      { begun: "run the", rest: " tests too", sent: ["run the tests too"] },
      { begun: "y", rest: "", sent: ["y"] },
      { begun: "m", rest: "\x7fy", sent: ["y"] },
      { begun: "m", rest: "\x7f", sent: [] },
    ])("is not answered by the line begun before it: %j", async ({ begun, rest, sent }) => {
      const session = runningSession();
      const chat = await resumeRunning(true);
      chat.type(begun);
      await requestApproval(chat, "exec_command");
      const question = chat.next(t.approvePrompt());
      chat.type(`${rest}\r`);
      await question();
      await vi.waitFor(() => expect(steerTexts(session)).toEqual(sent));
      // The next Enter comes by reflex, or the key is held.
      const again = chat.next(t.approveTooSoon());
      chat.type("\r");
      await again();
      expect(decisions()).toEqual([]);
      await read();
      chat.type("\r");
      await vi.waitFor(() => expect(decisions()).toEqual([{ decision: "allow" }]));
      await endAndExit(chat, session, "\r");
    });

    const second = (): unknown =>
      server.requests.find((r) => r.path.endsWith("/approvals/c2"))?.body;
    const askSecond = (): void => {
      const next = toolCall({ name: "exec_command", arguments: "{}", toolCallId: "c2" });
      server.emitServerEvent(SESSION_ID, { type: "approval_request", toolCall: next });
    };

    it.each(["y\r", "\r"])(
      "is not answered by %j typed twice for the call before it",
      async (answer) => {
        const session = runningSession();
        const chat = await resumeRunning(true);
        await requestApproval(chat, t.approvePrompt());
        askSecond();
        await read();
        const tooSoon = chat.next(t.approveTooSoon());
        chat.type(answer);
        await new Promise((resolve) => setTimeout(resolve, 70));
        chat.type(answer);
        await tooSoon();
        expect(decisions()).toEqual([{ decision: "allow" }]);
        expect([second(), steerTexts(session)]).toEqual([undefined, []]);
        await read();
        chat.type(answer);
        await vi.waitFor(() => expect(second()).toEqual({ decision: "allow" }));
        await endAndExit(chat, session, "\r");
      },
    );

    it("is not answered by the Enter meant for a question that was withdrawn", async () => {
      const session = runningSession();
      const chat = await resumeRunning(true);
      await requestApproval(chat, t.approvePrompt());
      askSecond();
      await read();
      const replaced = chat.next(t.approvePrompt());
      server.emit(SESSION_ID, approvalDecision("deny", "c1"));
      await replaced();
      const tooSoon = chat.next(t.approveTooSoon());
      chat.type("\r");
      await tooSoon();
      expect([decisions(), second()]).toEqual([[], undefined]);
      chat.type("n\r");
      await vi.waitFor(() => expect(second()).toEqual({ decision: "deny" }));
      await endAndExit(chat, session, "\r");
    });

    it("is denied by Ctrl-C while a line is being written, and the line stays", async () => {
      const session = runningSession();
      const chat = await resumeRunning(true);
      chat.type("unfinished");
      await requestApproval(chat, "exec_command");
      const denied = chat.next("[denied]");
      chat.type("\x03");
      await denied();
      chat.type(" draft\r");
      await vi.waitFor(() => expect(steerTexts(session)).toEqual(["unfinished draft"]));
      expect(decisions()).toEqual([{ decision: "deny" }]);
      expect(session.aborts).toBe(0);
      await endAndExit(chat, session, "\r");
    });

    it("closes when the run ends, and what is being typed stays", async () => {
      const session = runningSession();
      const chat = await resumeRunning(true);
      await requestApproval(chat, t.approvePrompt());
      chat.type("next");
      const prompt = chat.next("> next");
      endRun(session);
      await prompt();
      chat.type(" task\r");
      await vi.waitFor(() => expect(taskTexts(session)).toEqual(["next task"]));
      expect(session.steers).toEqual([]);
      expect(decisions()).toEqual([]);
      chat.type("/exit\r");
      await chat.done;
    });

    it("closes when the call is answered elsewhere, and typing steers the run again", async () => {
      const session = runningSession();
      const chat = await resumeRunning(true);
      await requestApproval(chat, t.approvePrompt());
      const approved = chat.next("[approved]");
      server.emit(SESSION_ID, approvalDecision("allow", "c1"));
      await approved();
      const steering = chat.next(t.steerPrompt());
      chat.type("y");
      await steering();
      chat.type("\r");
      await vi.waitFor(() => expect(steerTexts(session)).toEqual(["y"]));
      expect(decisions()).toEqual([]);
      await endAndExit(chat, session, "\r");
    });

    it("stays open for a subagent's call when the run ends: the subagent goes on", async () => {
      const session = runningSession();
      const chat = await resumeRunning(true);
      await requestApproval(chat, t.approvePrompt(), ["session-child"]);
      const prompt = chat.next("> ");
      endRun(session);
      await read();
      chat.type("y\r");
      await vi.waitFor(() => expect(decisions()).toEqual([{ decision: "allow" }]));
      await prompt();
      chat.type("/exit\r");
      await chat.done;
    });

    it("is not answered by other text or a paste, which are sent as messages", async () => {
      const session = runningSession();
      const chat = await resumeRunning(true);
      await requestApproval(chat, t.approvePrompt());
      await read();
      for (const typed of ["next message\r", "\x1b[200~y\x1b[201~\r"]) {
        const again = chat.next(t.approveTooSoon());
        chat.type(`${typed}\r`); // and a second Enter by reflex
        await again();
      }
      await vi.waitFor(() => expect(steerTexts(session)).toEqual(["next message", "y"]));
      expect(decisions()).toEqual([]);
      chat.type("n\r draft"); // the answer and more typing in one chunk
      await vi.waitFor(() => expect(decisions()).toEqual([{ decision: "deny" }]));
      expect(chat.printed().slice(chat.printed().lastIndexOf("[denied]"))).toContain("draft");
      chat.type("\r");
      await vi.waitFor(() => expect(steerTexts(session)).toEqual(["next message", "y", "draft"]));
      await endAndExit(chat, session, "\r");
    });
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

  it.each([
    ["y\n", "allow"],
    ["n\n", "deny"],
    ["\n", "deny"],
    [null, "deny"], // the pipe ends
  ])("asks the approval the Task waits on, and %j from a pipe is %s", async (line, decision) => {
    const call = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"rm -rf dist"}',
      toolCallId: "c1",
    });
    const session = runningSession([call]);
    server.pendingApprovals = [{ type: "approval_request", toolCall: call }];
    const chat = startChat(["--resume", "cec67b17"]);
    await vi.waitFor(() => expect(chat.printed()).toContain(t.approvePrompt(false)));
    if (line === null) chat.end();
    else chat.type(line);
    await vi.waitFor(() =>
      expect(
        server.requests.find((r) => r.method === "POST" && r.path.endsWith("/approvals/c1"))?.body,
      ).toEqual({ decision }),
    );
    if (line === null) await chat.done;
    else await endAndExit(chat, session);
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

describe("chat while its server is away", () => {
  const away = t.client.streamWaiting("fetch failed");
  const said = (chat: Chat) => vi.waitFor(() => expect(chat.printed()).toContain(away));
  const prompted = (chat: Chat) =>
    vi.waitFor(() => expect(chat.printed().endsWith("> ")).toBe(true));

  /** An answer as the server streams it. */
  const answer = (text: string): unknown[] => [
    partialText("start", text),
    partialText("stop"),
    assistantText(text),
  ];

  it("says so once, and goes on with the run once it is back", async () => {
    const session = runningSession(answer("Looking."));
    const chat = await resumeRunning();
    server.vanish();
    await said(chat);
    await vi.waitFor(() => expect(server.missed).toBeGreaterThan(20));
    server.comeBack();
    const resumed = chat.next(t.client.streamResynced());
    await resumed();
    for (const record of answer("Found it.")) server.emit(SESSION_ID, record);
    await vi.waitFor(() => expect(chat.printed()).toContain("Found it."));
    await endAndExit(chat, session);
    expect(occurrences(chat.printed(), away)).toBe(1);
    expect(occurrences(chat.printed(), "Looking.")).toBe(1);
  });

  it("prompts again when the message it had just sent was answered meanwhile", async () => {
    server.hangTasks = true;
    const session = server.addSession({ sessionId: SESSION_ID });
    const chat = startChat(["--resume", "cec67b17"]);
    await prompted(chat);
    // The server takes the message and is gone before it has said that a run began.
    const quiet = vi.spyOn(server, "emitServerEvent").mockImplementation(() => undefined);
    const prompt = chat.next("> ");
    chat.type("one more\n");
    await vi.waitFor(() => expect(taskTexts(session)).toEqual(["one more"]));
    session.status = "idle";
    quiet.mockRestore();
    server.vanish();
    await said(chat);
    server.comeBack();
    await prompt();
    chat.type("/exit\n");
    await chat.done;
  });

  it("says once that the run is lost when the server is back without the Session", async () => {
    runningSession();
    const chat = await resumeRunning();
    server.vanish();
    await said(chat);
    server.sessions.delete(SESSION_ID);
    server.comeBack();
    await prompted(chat);
    chat.type("/exit\n");
    await chat.done;
    expect(occurrences(chat.printed(), t.client.streamLost("").trimEnd())).toBe(1);
  });

  it("leaves on Ctrl-C, says how to come back, and asks no more", async () => {
    runningSession();
    const chat = await resumeRunning(true);
    server.vanish();
    await said(chat);
    chat.type("\u0003");
    await chat.done;
    expect(chat.printed()).toContain(`--resume ${SESSION_ID}`);
    const { missed } = server;
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(server.missed).toBe(missed);
  });

  it("still stops the Task on Ctrl-C when the connection dropped only for a moment", async () => {
    const session = runningSession();
    const chat = await resumeRunning(true);
    pause.ms = 200;
    server.vanish();
    server.comeBack();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const resumed = chat.next(t.client.streamResynced());
    chat.type("\u0003");
    await vi.waitFor(() => expect(session.aborts).toBe(1));
    await resumed();
    await endAndExit(chat, session, "\r");
  });

  it("says so too while the server is starting, and nothing else on the terminal", async () => {
    const stderr = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    const session = runningSession();
    const chat = await resumeRunning();
    const resumed = chat.next(t.client.streamResynced());
    server.starting = true;
    server.vanish();
    server.comeBack();
    await vi.waitFor(() =>
      expect(chat.printed()).toContain(
        t.client.streamWaiting(t.client.httpError(503, "http_error", "")),
      ),
    );
    server.starting = false;
    await resumed();
    await endAndExit(chat, session);
    expect(stderr).not.toHaveBeenCalled();
  });

  /** Questions the server tells again to whoever comes back while it waits; the first is on the screen. */
  const openQuestions = async (tty: boolean, ids = ["c1"], origin?: string[]): Promise<Chat> => {
    server.pendingApprovals = ids.map((toolCallId) => ({
      type: "approval_request",
      toolCall: {
        ...toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId }),
        ...(origin ? { origin } : {}),
      },
    }));
    const chat = await resumeRunning(tty);
    await vi.waitFor(() => expect(chat.printed()).toContain(t.approvePrompt(tty)));
    return chat;
  };
  const decisions = (): unknown[] =>
    server.requests
      .filter((r) => r.method === "POST" && r.path.includes("/approvals/"))
      .map((r) => [r.path.split("/").at(-1), (r.body as { decision: unknown }).decision]);

  it.each([
    { tty: true },
    { tty: false },
    { tty: true, origin: ["session-child"] }, // a subagent's call
  ])("closes a question that went with the server: %j", async ({ tty, origin }) => {
    const enter = tty ? "\r" : "\n";
    const session = runningSession();
    const chat = await openQuestions(tty, ["c1"], origin);
    server.vanish();
    await said(chat);
    session.status = "idle"; // the run went with the server
    const prompt = chat.next("> ");
    server.comeBack();
    await prompt();
    chat.type(`/exit${enter}`);
    await chat.done;
    expect(decisions()).toEqual([]);
  });

  it("asks all questions again that the server still waits on, and none has an answer yet", async () => {
    const session = runningSession();
    const chat = await openQuestions(true, ["c1", "c2"]);
    chat.type("n");
    server.vanish();
    await said(chat);
    const waits = chat.next(t.approvalAfterLine());
    server.comeBack();
    await waits();
    let question = chat.next(t.approvePrompt());
    chat.type("\r"); // begun at the lost question: no answer to this one
    await question();
    await vi.waitFor(() => expect(steerTexts(session)).toEqual(["n"]));
    expect(decisions()).toEqual([]);
    question = chat.next(t.approvePrompt());
    await read();
    chat.type("y\r");
    await question();
    chat.type("n\r");
    await vi.waitFor(() =>
      expect(decisions()).toEqual([
        ["c1", "allow"],
        ["c2", "deny"],
      ]),
    );
    await endAndExit(chat, session, "\r");
  });

  it("is quiet at the prompt, fails a message at once, and follows the next message once it is back", async () => {
    server.onTask = () => answer("Here it is.");
    server.addSession({ sessionId: SESSION_ID });
    const chat = startChat(["--resume", "cec67b17"]);
    await prompted(chat);
    server.vanish();
    await vi.waitFor(() => expect(server.missed).toBeGreaterThan(20));
    const failed = chat.next(t.error("fetch failed")); // at once, not after a new stream's tries
    chat.type("anyone there\n");
    await failed();
    await prompted(chat);
    server.comeBack();
    const answered = chat.next("Here it is.");
    chat.type("where is it\n");
    await answered();
    await prompted(chat);
    chat.type("/exit\n");
    await chat.done;
    expect(chat.printed()).not.toContain(away);
  });
});
