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
 * - Given an open approval, then only y and n answer it: any other line or a paste goes to the
 *   Task as a message, a bare Enter does nothing, and the question is asked again.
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
 * - Given an approval question in a terminal, when a line is typed that is neither yes nor no, then
 *   the server hears nothing, the chat says so and asks again, where Enter alone answers nothing,
 *   and the next clear answer is the one sent.
 * - Given a message being typed when the question comes, then the Enter meant to send it answers
 *   nothing, and the message is back in the line, whole, once the question is answered; what is
 *   typed on without a pause goes to the message, a `y` too.
 * - Given a line and its Enter on their way when the question comes, then they are the message
 *   they were typed as, not the answer.
 * - Given an approval question, when text is pasted at it, then neither the paste nor the Enter
 *   behind it answers, also where the terminal hands the paste over line by line and its first line
 *   is a yes: the chat asks again, and the text is the message once the question is answered.
 * - Given an approval question with no message waiting, then Enter alone does what the keys say,
 *   but not before there was time to read it: sooner it answers nothing.
 * - Given the input ends at the question, then the call is denied.
 * - Given two questions and a no typed at the first, when the first goes (its subagent is stopped,
 *   or a page answers it) before Enter, then that Enter decides nothing and sends nothing: the
 *   second takes a typed yes or no only, and a draft set aside comes back unsent. Whoever is still
 *   writing that draft writes on: their keys are its own.
 * - Given a question whose run ends or is stopped elsewhere, then it goes and the chat prompts
 *   again; the Enter that was meant for it sends nothing. A subagent's question that waits on
 *   after the run is named, with where to answer it.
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
 * - Given a question is open when the server goes away, then it goes, and no key meant for
 *   it answers another; it is asked again only when the server, back, still waits for it.
 * - Given the server is away, then Ctrl-C leaves the chat.
 * - Given the server was away while the chat waited at its prompt, then the next message is followed.
 * - Given a new chat over a pipe in a Project that asks, when a call needs an approval, then the
 *   run is stopped and the chat exits 1 naming --approve, though the input is over; no piped line
 *   answers it. A run that never asks is shown to its end.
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
import { watchTask, type SessionStream } from "../src/server-task.js";
import {
  approvalAnswer,
  getMessages,
  SETTLE_MS,
  type ServerClient,
} from "@prismshadow/penguin-server/cli";
import { FakeServer, type FakeSessionState } from "./fake-server.js";

// The pauses between two tries, cut short.
const retry = vi.hoisted(() => ({ ms: 1 }));
vi.mock("node:timers/promises", async (original) => {
  const real = await original<typeof import("node:timers/promises")>();
  return {
    ...real,
    // Only the stream's: its pause ends with a signal.
    setTimeout: (ms: number, value?: unknown, opts?: { signal?: AbortSignal }) =>
      real.setTimeout(opts?.signal ? retry.ms : ms, value, opts),
  };
});

const t = getMessages("en");
const FLOOD = 200_000;
const SESSION_ID = "session-2026-11-06-13-09-04-cec67b17";

let server: FakeServer;
let uninstall: () => void;
/** How far the chat's clock is ahead: a pause in typing is a gap on it, and no test waits for one. */
let ahead = 0;
const pause = (): void => {
  ahead += 10_000;
};

beforeEach(() => {
  ahead = 0;
  const now = Date.now;
  vi.spyOn(Date, "now").mockImplementation(() => now() + ahead);
  server = new FakeServer();
  uninstall = server.install();
});
afterEach(() => {
  uninstall();
  retry.ms = 1;
  vi.restoreAllMocks();
});

interface Chat {
  /** Writes to the chat's stdin. */
  type(text: string): void;
  /** Ends the chat's stdin. */
  end(): void;
  /** Everything the chat has printed so far. */
  printed(): string;
  /** Resolves once the chat has printed `text` after everything it had printed when called. */
  next(text: string): () => Promise<void>;
  /** Types `text` the moment the chat prints `cue`, before it does anything else. */
  typeOn(cue: string, text: string): void;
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
  let cued: { cue: string; text: string } | null = null;
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    printed += String(chunk);
    // A chat that repeats itself without a pause leaves no timer a turn, a test's own included.
    if (printed.length > FLOOD) throw new Error("the chat prints without end");
    if (cued && String(chunk).includes(cued.cue)) {
      stdin.write(cued.text);
      cued = null;
    }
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
    typeOn: (cue, text) => {
      cued = { cue, text };
    },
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

/** The running Task asks whether it may run `ls`. */
function askApproval(): void {
  server.emitServerEvent(SESSION_ID, {
    type: "approval_request",
    toolCall: toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId: "approval" }),
  });
}

/** The decisions the server was sent, in order. */
const decisions = (): unknown[] =>
  server.requests
    .filter((r) => r.method === "POST" && r.path.includes("/approvals/"))
    .map((r) => (r.body as { decision: unknown }).decision);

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
    const question = chat.next(t.approvePrompt("ask"));
    askApproval();
    await question();
    pause();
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

  it.each([
    ["n", "deny"],
    // The next line of a piped file, meant as a message: no yes, so nothing is approved.
    ["also check the docs", "deny"],
    ["yes", "allow"],
  ])("asks the approval the Task waits on, and piped %j answers %s", async (line, decision) => {
    const call = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"rm -rf dist"}',
      toolCallId: "c1",
    });
    const session = runningSession([call]);
    server.pendingApprovals = [{ type: "approval_request", id: "question-1", toolCall: call }];
    const chat = startChat(["--resume", "cec67b17"]);
    await vi.waitFor(() => expect(chat.printed()).toContain(t.approvePrompt("deny")));
    chat.type(`${line}\n`);
    await vi.waitFor(() =>
      expect(
        server.requests.find((r) => r.method === "POST" && r.path.endsWith("/approvals/c1"))?.body,
      ).toEqual({ decision, id: "question-1" }),
    );
    await endAndExit(chat, session);
  });

  /** Two subagents' questions, the first of them on the screen over a draft that is set aside. */
  const twoQuestions = async () => {
    const answers: unknown[] = [];
    server.onApproval = (_session, _callId, body) => void answers.push(body);
    const session = runningSession();
    const chat = await resumeRunning(true);
    chat.type("why");
    const first = chat.next(t.approvePrompt("ask").trimEnd());
    for (const origin of [["first"], ["second"]]) {
      server.emitServerEvent(SESSION_ID, {
        type: "approval_request",
        id: `of ${origin[0]}`,
        toolCall: toolCall({
          name: "exec_command",
          arguments: `{"cmd":"echo ${origin[0]}"}`,
          toolCallId: "exec_command",
        }),
        origin,
      });
    }
    await first();
    return { answers, session, chat };
  };

  it.each([
    {
      how: "stopped",
      said: t.approveStopped(),
      go: () =>
        server.emitServerEvent(SESSION_ID, {
          type: "approval_closed",
          toolCallId: "exec_command",
          origin: ["first"],
        }),
    },
    {
      how: "answered on a page",
      said: t.approveElsewhere(),
      go: () =>
        server.emit(SESSION_ID, {
          ...approvalDecision("deny", "exec_command"),
          origin: ["first"],
        }),
    },
  ])("hands nothing typed at a question that is $how to the next one", async ({ said, go }) => {
    const { answers, session, chat } = await twoQuestions();
    pause();
    const typed = chat.next(t.approvePrompt("ask").trimEnd());
    chat.type("n");
    await typed();
    const second = chat.next(t.approvePrompt("ask"));
    go();
    await vi.waitFor(() => expect(chat.printed()).toContain(said));
    chat.type("\r");
    await second();
    const again = chat.next(t.approvePrompt("ask"));
    chat.type("\r");
    await again();
    expect(chat.printed()).toContain(t.approveUnclear());
    expect(answers).toEqual([]);
    chat.type("n\r");
    await vi.waitFor(() => expect(answers).toEqual([{ decision: "deny", id: "of second" }]));
    expect(steerTexts(session)).toEqual([]);
    await vi.waitFor(() => expect(chat.printed()).toMatch(/> Steer why(\x1b\[\d+G)?$/));
    chat.type("\x15"); // Ctrl-U empties the line
    await endAndExit(chat, session, "\r");
  });

  it("lets whoever is still writing when a question goes write on", async () => {
    const { answers, session, chat } = await twoQuestions();
    chat.type(" no");
    const second = chat.next(t.approvePrompt("ask").trimEnd());
    server.emitServerEvent(SESSION_ID, {
      type: "approval_closed",
      toolCallId: "exec_command",
      origin: ["first"],
    });
    await second();
    pause();
    chat.type("n\r");
    await vi.waitFor(() => expect(answers).toEqual([{ decision: "deny", id: "of second" }]));
    chat.type("t\r");
    await vi.waitFor(() => expect(steerTexts(session)).toEqual(["why not"]));
    await endAndExit(chat, session, "\r");
  });

  it("asks again after a line that is neither yes nor no, and sends the next clear answer", async () => {
    const session = runningSession();
    const chat = await resumeRunning(true);
    const question = chat.next(t.approvePrompt());
    askApproval();
    await question();
    for (const line of ["nein", "拒绝它", "stop"]) {
      const again = chat.next(t.approveUnclear());
      chat.type(`${line}\r`);
      await again();
    }
    // Enter alone would have approved at the first question; at a repeated one it is no answer.
    const enter = chat.next(t.approvePrompt("ask"));
    chat.type("\r");
    await enter();
    expect(decisions()).toEqual([]);
    chat.type("不\r");
    await vi.waitFor(() => expect(decisions()).toEqual(["deny"]));
    expect(steerTexts(session)).toEqual([]);
    await endAndExit(chat, session, "\r");
  });

  it("does not take the Enter of a message being typed for a yes, and gives the message back", async () => {
    const session = runningSession();
    const chat = await resumeRunning(true);
    chat.type("keep the old file");
    const question = chat.next(t.approvePrompt("ask"));
    askApproval();
    await question();
    const again = chat.next(t.approveUnclear());
    chat.type("\r");
    await again();
    expect(decisions()).toEqual([]);
    pause();
    chat.type("n\r");
    await vi.waitFor(() => expect(decisions()).toEqual(["deny"]));
    expect(steerTexts(session)).toEqual([]);
    chat.type("\r");
    await vi.waitFor(() => expect(steerTexts(session)).toEqual(["keep the old file"]));
    await endAndExit(chat, session, "\r");
  });

  it.each([
    { how: "ends", closes: [] },
    { how: "is stopped from a page", closes: [["first"], ["second"]] },
  ])("gives the prompt back when the run $how with its question open", async ({ closes }) => {
    const { answers, session, chat } = await twoQuestions();
    pause();
    const prompt = chat.next("> why");
    for (const origin of closes) {
      server.emitServerEvent(SESSION_ID, {
        type: "approval_closed",
        toolCallId: "exec_command",
        origin,
      });
    }
    endRun(session);
    await prompt();
    expect(occurrences(chat.printed(), t.approveStopped())).toBe(closes.length > 0 ? 1 : 0);
    // A question that nothing closed waits on: a subagent's in the background.
    expect(occurrences(chat.printed(), t.approveStays())).toBe(closes.length > 0 ? 0 : 1);
    chat.type("\r");
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS + 50));
    expect(taskTexts(session)).toEqual([]);
    expect(answers).toEqual([]);
    chat.type("\x03");
    chat.type("/exit\r");
    await chat.done;
  });

  it.each([
    ["at once", () => {}],
    ["after a look at the screen", pause],
  ])(
    "does not take the end of a message for a yes when its Enter comes %s",
    async (_when, wait) => {
      const session = runningSession();
      const chat = await resumeRunning(true);
      chat.type("wh");
      // The question comes in the middle of the word, and the writer types on.
      const question = chat.next(t.approvePrompt("ask").trimEnd());
      askApproval();
      await question();
      const again = chat.next(t.approveUnclear());
      chat.type("y");
      wait();
      chat.type("\r");
      await again();
      expect(decisions()).toEqual([]);
      pause();
      chat.type("n\r");
      await vi.waitFor(() => expect(decisions()).toEqual(["deny"]));
      chat.type("\r");
      await vi.waitFor(() => expect(steerTexts(session)).toEqual(["why"]));
      await endAndExit(chat, session, "\r");
    },
  );

  it.each([
    { what: "one line", keys: "\x1b[200~do not do that\x1b[201~", sent: "do not do that" },
    { what: "two lines", keys: "\x1b[200~not that\rsee\x1b[201~", sent: "not that\nsee" },
    { what: "a line behind a typed y", keys: "y\x1b[200~ but\x1b[201~", sent: "y but" },
    { what: "lines without brackets", keys: "y\rbut not this\r", sent: "y\nbut not this" },
    { what: "a last line without a break", keys: "y\rbut not", sent: "y\nbut not" },
  ])("takes $what pasted at the question for a message, not for a yes", async ({ keys, sent }) => {
    const session = runningSession();
    const chat = await resumeRunning(true);
    const question = chat.next(t.approvePrompt());
    askApproval();
    await question();
    pause();
    const again = chat.next(t.approvePrompt("ask"));
    // A key before the paste is on the line when the paste comes, as from a hand.
    if (keys.startsWith("y\x1b")) chat.type("y");
    await new Promise((resolve) => setImmediate(resolve));
    chat.type(keys.replace(/^y(?=\x1b)/, ""));
    await again();
    expect(chat.printed()).toContain(t.approveUnclear());
    pause();
    const enter = chat.next(t.approvePrompt("ask"));
    chat.type("\r");
    await enter();
    expect(decisions()).toEqual([]);
    chat.type("n\r");
    await vi.waitFor(() => expect(decisions()).toEqual(["deny"]));
    expect(steerTexts(session)).toEqual([]);
    chat.type("\r");
    await vi.waitFor(() => expect(steerTexts(session)).toEqual([sent]));
    await endAndExit(chat, session, "\r");
  });

  it("keeps a message being typed when Ctrl-C denies the question over it", async () => {
    const session = runningSession();
    const chat = await resumeRunning(true);
    chat.type("wh");
    const question = chat.next(t.approvePrompt("ask").trimEnd());
    askApproval();
    await question();
    chat.type("y");
    chat.type("\x03");
    await vi.waitFor(() => expect(decisions()).toEqual(["deny"]));
    // Long after the question the keys are the message's, as before it.
    pause();
    chat.type(" now\r");
    await vi.waitFor(() => expect(steerTexts(session)).toEqual(["why now"]));
    await endAndExit(chat, session, "\r");
  });

  it("sends a message whose keys were on their way when the question came, and answers nothing with it", async () => {
    const session = runningSession();
    const chat = await resumeRunning(true);
    const question = chat.next(t.approvePrompt());
    // The call's own line comes first, and the keys with it: ahead of the question.
    chat.typeOn("exec_command", "yes\r");
    askApproval();
    await question();
    await vi.waitFor(() => expect(steerTexts(session)).toEqual(["yes"]));
    expect(decisions()).toEqual([]);
    chat.type("n\r");
    await vi.waitFor(() => expect(decisions()).toEqual(["deny"]));
    await endAndExit(chat, session, "\r");
  });

  it("lets Enter alone do what the prompt's capital says when no message waits", async () => {
    const session = runningSession();
    const chat = await resumeRunning(true);
    const question = chat.next(t.approvePrompt());
    askApproval();
    await question();
    pause();
    chat.type("\r");
    await vi.waitFor(() => expect(decisions()).toEqual([approvalAnswer("")]));
    await endAndExit(chat, session, "\r");
  });

  it.each(["\r", "y\r"])(
    "asks again after %j before anybody can have read the question",
    async (yes) => {
      const session = runningSession();
      const chat = await resumeRunning(true);
      const question = chat.next(t.approvePrompt());
      askApproval();
      await question();
      for (const keys of [yes, "y\r"]) {
        const again = chat.next(t.approvePrompt("ask"));
        chat.type(keys);
        await again();
      }
      expect(chat.printed()).toContain(t.approveTooSoon());
      expect(decisions()).toEqual([]);
      chat.type("n\r");
      await vi.waitFor(() => expect(decisions()).toEqual(["deny"]));
      await endAndExit(chat, session, "\r");
    },
  );

  it("denies when the input ends at the question", async () => {
    runningSession();
    const chat = await resumeRunning();
    const question = chat.next(t.approvePrompt("deny"));
    askApproval();
    await question();
    chat.end();
    await vi.waitFor(() => expect(decisions()).toEqual(["deny"]));
    await chat.done;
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

  it("says once what the server answers when it is back without the Session", async () => {
    runningSession();
    const chat = await resumeRunning();
    server.vanish();
    await said(chat);
    server.sessions.delete(SESSION_ID);
    server.comeBack();
    await prompted(chat);
    chat.type("/exit\n");
    await chat.done;
    expect(occurrences(chat.printed(), "Session does not exist.")).toBe(1);
    expect(chat.printed()).not.toContain(t.client.streamLost("").trimEnd());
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
    retry.ms = 200;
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
    await vi.waitFor(() =>
      expect(chat.printed()).toContain(t.approvePrompt(tty ? "allow" : "deny")),
    );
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
    chat.type(enter); // meant for the question
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS + 50));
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
    // What was typed at the lost question is no answer to this one, nor is Enter alone.
    let question = chat.next(t.approvePrompt("ask"));
    server.comeBack();
    await question();
    pause();
    question = chat.next(t.approvePrompt("ask"));
    chat.type("\r");
    await question();
    expect(decisions()).toEqual([]);
    pause();
    question = chat.next(t.approvePrompt("allow"));
    chat.type("y\r");
    await question();
    pause();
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

describe("a new chat over a pipe, in a Project that asks", () => {
  /** What the server was told about the call. */
  let decisions: unknown[];
  /** What the run does once its Task has started. */
  let asks: boolean;
  let said: string;
  const prevExitCode = process.exitCode;
  beforeEach(() => {
    decisions = [];
    asks = true;
    said = "";
    server.pinnedApprovalMode = "always-ask";
    server.hangTasks = true;
    server.onTask = (session) => {
      if (asks) {
        const call = toolCall({ name: "exec_command", arguments: "{}", toolCallId: "c1" });
        server.emitServerEvent(session.sessionId, { type: "approval_request", toolCall: call });
      }
      return [];
    };
    server.onApproval = (session, _callId, body) => {
      decisions.push(body?.decision);
      server.finishRun(session.sessionId);
    };
    vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      said += String(chunk);
      return true;
    });
  });
  afterEach(() => {
    process.exitCode = prevExitCode;
  });
  const created = () => [...server.sessions.values()][0]!;

  it.each([
    ["the input is still open", false],
    ["the input is over", true],
  ])("stops at the first call that needs an approval: %s", async (_name, over) => {
    const chat = startChat([]);
    chat.type("clean up\n");
    if (over) chat.end();
    await chat.done;
    expect(said).toContain(t.run.approvalNoTerminal("exec_command", "always-ask"));
    expect(process.exitCode).toBe(1);
    expect(created().aborts).toBe(1);
    expect(decisions).toEqual(["deny"]);
  });

  it.each([
    ["without --approve", []],
    ["with --approve allow-all", ["--approve", "allow-all"]],
  ])("stops at a call that a command-policy rule asks about, %s", async (_name, argv) => {
    server.pinnedApprovalMode = null;
    server.onTask = (session) => {
      server.emitServerEvent(session.sessionId, {
        type: "approval_request",
        toolCall: toolCall({ name: "exec_command", arguments: "{}", toolCallId: "c1" }),
        reason: { kind: "policy", rule: "gh-pr-merge" },
      });
      return [];
    };
    const chat = startChat(argv);
    chat.type("merge it\n");
    await chat.done;
    expect(said).toContain(t.run.approvalRule("exec_command", "gh-pr-merge"));
    expect(process.exitCode).toBe(1);
    expect(decisions).toEqual(["deny"]);
  });

  it("shows a run that never asks to its end, though the input is over", async () => {
    asks = false;
    const chat = startChat([]);
    chat.type("say hello\n");
    chat.end();
    await vi.waitFor(() => expect(created()?.tasks).toHaveLength(1));
    server.finishRun(created().sessionId, [partialText("start", "All tidy."), partialText("stop")]);
    await chat.done;
    expect(chat.printed()).toContain("All tidy.");
    expect(process.exitCode).toBe(prevExitCode);
    expect(created().aborts).toBe(0);
  });

  it("reads the answer from the input when --approve was given", async () => {
    const chat = startChat(["--approve", "always-ask"]);
    chat.type("clean up\n");
    await vi.waitFor(() => expect(chat.printed()).toContain(t.approvePrompt("deny")));
    chat.type("n\n");
    await vi.waitFor(() => expect(decisions).toEqual(["deny"]));
    chat.end();
    await chat.done;
    expect(created().aborts).toBe(0);
  });
});
