/**
 * chat: text typed for a message never answers an approval question. Drives the real REPL on a
 * fake terminal (raw mode, bracketed paste) or over a pipe against the in-process fake server;
 * only the clock behind the question's first moment is faked.
 *
 * - Given a message half typed when the question appears, when its rest and Enter follow, then
 *   the call is neither allowed nor denied, the chat says so and asks again, Enter allows, and
 *   the whole message is back in the input line.
 * - Given such a message, when only Enter follows, however late, then it isn't an answer either;
 *   an early `y` belongs to the message, a later one is an answer.
 * - Given nothing typed before, when `y` comes at once, also as `y\r\n` and for one question after
 *   the other, then each allows.
 * - Given nothing typed before, when Enter comes at once and is held, then the chat says once that
 *   it is no answer; after a pause Enter allows.
 * - Given a question that is read first, when a line of message text is entered, then it goes to
 *   the message and the question is asked again; a line that ends in `\` keeps its line break
 *   and its message stays unfinished, so a late Enter doesn't allow.
 * - Given a paste at the question, then it waits for the message, the question is asked again, and
 *   the Enter that was to send the paste doesn't allow the call.
 * - Given the question's first moment, when `n` is entered or Ctrl-C pressed, then it denies at
 *   once and the half-typed message comes back.
 * - Given a half-typed message, when the question is answered with a double or held Enter, then the
 *   message isn't sent; after a pause Enter sends it.
 * - Given a question that is decided elsewhere or whose run ends, when the next line comes, soon or
 *   late, on a terminal or over a pipe, then the line ends that question and nothing else: no
 *   answer to the next one, no message. On a terminal the chat says that the question is over, and
 *   text that is no answer goes to the message.
 * - Given a question that has closed, when a message is typed at once, then its Enter sends it.
 * - Given a pipe, when any line follows the question at once, then it answers as it always did.
 */
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";
import {
  approvalDecision,
  taskBegin,
  taskEnd,
  toolCall,
  userText,
} from "@prismshadow/penguin-core";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { FakeServer, type FakeSessionState } from "@prismshadow/penguin-cli-runtime/testing";
import { registerChatCommand } from "../src/commands/chat.js";

const t = getMessages("en");
const ID = "session-2026-11-06-13-09-04-cec67b17";

let server: FakeServer;
let uninstall: () => void;
let session: FakeSessionState;
let stdin: PassThrough & { isTTY?: boolean; setRawMode?: (mode: boolean) => unknown };
let printed: string;
let restore: () => void;
let done: Promise<unknown>;
let clock: number;

beforeEach(() => {
  server = new FakeServer();
  uninstall = server.install();
  server.liveRun = [taskBegin(), userText("fix the failing test")];
  session = server.addSession({ sessionId: ID, status: "running" });
  clock = 1_000;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
});
afterEach(async () => {
  stdin.end();
  await done;
  restore();
  uninstall();
  vi.restoreAllMocks();
});

const shows = (text: string, from = 0): Promise<void> =>
  vi.waitFor(() => expect(printed.slice(from)).toContain(text));

function ask(id: string): void {
  server.emitServerEvent(ID, {
    type: "approval_request",
    toolCall: toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId: id }),
  });
}

/** Resumes the running Session, types `before`, and lets the server ask for one approval. */
async function askWhileTyping(before: string, tty = true): Promise<void> {
  stdin = new PassThrough();
  if (tty) {
    stdin.isTTY = true;
    stdin.setRawMode = () => stdin;
  }
  const props = {
    stdin: Object.getOwnPropertyDescriptor(process, "stdin")!,
    isTTY: Object.getOwnPropertyDescriptor(process.stdout, "isTTY"),
  };
  Object.defineProperty(process, "stdin", { value: stdin, configurable: true });
  Object.defineProperty(process.stdout, "isTTY", { value: tty, configurable: true });
  restore = () => {
    Object.defineProperty(process, "stdin", props.stdin);
    if (props.isTTY) Object.defineProperty(process.stdout, "isTTY", props.isTTY);
    else Reflect.deleteProperty(process.stdout, "isTTY");
  };
  printed = "";
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    printed += String(chunk);
    return true;
  });
  const program = new Command();
  program.exitOverride();
  registerChatCommand(program.command("chat"), t);
  done = program.parseAsync(["node", "penguin", "chat", "--resume", "cec67b17"]);
  await shows(t.chatFollowingResumed());
  stdin.write(before);
  ask("c1");
  await shows(t.approvePrompt());
}

const answers = (id = "c1"): unknown[] =>
  server.requests
    .filter((r) => r.path.endsWith(`/approvals/${id}`))
    .map((r) => (r.body as { decision: string }).decision);
const steers = (): string[] => session.steers.map((b) => String(b.text));

/** Types `keys` and waits until the chat has said that they are no answer and asked again. */
async function askedAgainAfter(keys: string): Promise<void> {
  const from = printed.length;
  stdin.write(keys);
  await shows(t.approvalNotAnswered(), from);
  await shows(t.approvePrompt(), printed.indexOf(t.approvalNotAnswered(), from));
  expect(answers()).toEqual([]);
}

/** Sends the message after the moment in which an Enter still belongs to the question. */
async function sendsLater(message: string): Promise<void> {
  clock += 701;
  stdin.write("\r");
  await vi.waitFor(() => expect(steers()).toEqual([message]));
}

/** Lets the chat read what was written to its terminal. */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));

/** Answers after the question has been read, and waits for the answer to reach the server. */
async function answerLater(keys: string, decision: "allow" | "deny"): Promise<void> {
  clock += 501;
  stdin.write(keys);
  await vi.waitFor(() => expect(answers()).toEqual([decision]));
}

describe("chat: what is typed for a message at an approval question", () => {
  it("doesn't answer with the end of a message begun before, and gives the message back", async () => {
    await askWhileTyping("check the do");
    await askedAgainAfter("cs\r");
    await answerLater("\r", "allow");
    await shows("> Steer check the docs");
    await sendsLater("check the docs");
  });

  it("puts the rest where the cursor stood", async () => {
    await askWhileTyping("check docs\x1b[D\x1b[D\x1b[D\x1b[D");
    await askedAgainAfter("the \r");
    await answerLater("\r", "allow");
    await sendsLater("check the docs");
  });

  it("doesn't take the Enter that was to send the message, however late", async () => {
    await askWhileTyping("check the docs");
    clock += 60_000;
    await askedAgainAfter("\r");
    await answerLater("\r", "allow");
    await sendsLater("check the docs");
  });

  it("takes y once the question has been there for a moment", async () => {
    await askWhileTyping("check the docs");
    await answerLater("y\r", "allow");
    await shows("> Steer check the docs");
  });

  it("leaves an early y to a message begun before", async () => {
    await askWhileTyping("only a tin");
    await askedAgainAfter("y\r");
    await answerLater("\r", "allow");
    await sendsLater("only a tiny");
  });

  it.each([
    ["\\r", "y\r"],
    ["\\r\\n", "yes\r\n"],
  ])("takes y at once when no message was begun, ended with %s", async (_name, keys) => {
    await askWhileTyping("");
    stdin.write(keys);
    await vi.waitFor(() => expect(answers()).toEqual(["allow"]));
    const from = printed.length;
    ask("c2");
    await shows(t.approvePrompt(), from);
    stdin.write(keys);
    await vi.waitFor(() => expect(answers("c2")).toEqual(["allow"]));
    expect(printed).not.toContain(t.approvalNotAnswered());
  });

  it("says once that an early Enter is no answer, however long it is held", async () => {
    await askWhileTyping("");
    await askedAgainAfter("\r");
    for (let i = 0; i < 40; i += 1) {
      clock += 33;
      stdin.write("\r");
    }
    await settled();
    expect(answers()).toEqual([]);
    expect(printed.split(t.approvalNotAnswered())).toHaveLength(2);
    await answerLater("\r", "allow");
  });

  it("gives message text entered at a question read before back to the message", async () => {
    await askWhileTyping("");
    clock += 5_000;
    await askedAgainAfter("also fix the docs\r");
    await askedAgainAfter("and the tests\r");
    await answerLater("y\r", "allow");
    await sendsLater("also fix the docs and the tests");
  });

  it("keeps the line break of a line that ends in a backslash", async () => {
    await askWhileTyping("");
    clock += 5_000;
    await askedAgainAfter("first\\\r");
    clock += 5_000;
    await askedAgainAfter("second\r");
    await answerLater("y\r", "allow");
    await sendsLater("first\nsecond");
  });

  it("keeps a paste for the message and doesn't take the Enter after it", async () => {
    await askWhileTyping("");
    await askedAgainAfter("\x1b[200~first\nsecond\x1b[201~");
    clock += 1_200;
    await askedAgainAfter("\r");
    await answerLater("\r", "allow");
    await sendsLater("first\nsecond");
  });

  it.each([
    ["n", "n\r"],
    ["Ctrl-C", "\x03"],
  ])("denies at once on %s and gives the message back", async (_name, keys) => {
    await askWhileTyping("check the docs");
    stdin.write(keys);
    await vi.waitFor(() => expect(answers()).toEqual(["deny"]));
    await shows("> Steer check the docs");
  });

  it("doesn't send a half-typed message with the rest of a double or held Enter", async () => {
    await askWhileTyping("check the do");
    clock += 501;
    stdin.write("y\r");
    await vi.waitFor(() => expect(answers()).toEqual(["allow"]));
    for (let i = 0; i < 20; i += 1) {
      clock += 600;
      stdin.write("\r");
    }
    await settled();
    expect(steers()).toEqual([]);
    stdin.write("cs");
    await sendsLater("check the docs");
  });

  it("sends a message typed right after the answer with its own Enter", async () => {
    await askWhileTyping("");
    await answerLater("y\r", "allow");
    stdin.write("check the docs\r");
    await vi.waitFor(() => expect(steers()).toEqual(["check the docs"]));
  });

  it("doesn't allow with a late Enter after a line that goes on", async () => {
    await askWhileTyping("");
    clock += 501;
    await askedAgainAfter("first \\\r");
    clock += 901;
    await askedAgainAfter("\r");
    await answerLater("y\r", "allow");
  });

  describe.each([
    ["on a terminal", true],
    ["over a pipe", false],
  ])("decided elsewhere, %s", (_where, tty) => {
    const enter = tty ? "\r" : "\n";
    /** c1 is open and read, then another client decides it; `after` ms later the reader types. */
    async function decidedElsewhere(after: number, next: boolean): Promise<void> {
      await askWhileTyping("", tty);
      if (next) ask("c2");
      clock += 5_000;
      await settled();
      server.emit(ID, approvalDecision("allow", "c1"));
      if (tty) await shows(t.approvalOver());
      else await settled();
      clock += after;
    }

    it.each([20, 1_000])("binds y after %d ms to that question, not to c2", async (after) => {
      await decidedElsewhere(after, true);
      const from = printed.length;
      stdin.write(`y${enter}`);
      await shows(t.approvePrompt(), from);
      await settled();
      expect(server.requests.filter((r) => r.path.includes("/approvals/"))).toEqual([]);
      clock += 501;
      stdin.write(`n${enter}`);
      await vi.waitFor(() => expect(answers("c2")).toEqual(["deny"]));
      expect(answers()).toEqual([]);
      expect(steers()).toEqual([]);
      expect(printed.includes(t.approvalOver())).toBe(tty);
    });

    it.each([20, 1_000])("sends y after %d ms nowhere without a next question", async (after) => {
      await decidedElsewhere(after, false);
      stdin.write(`y${enter}`);
      await settled();
      stdin.write(`check the docs${enter}`);
      await vi.waitFor(() => expect(steers()).toEqual(["check the docs"]));
      expect(answers()).toEqual([]);
    });

    it("sends y nowhere when the run has ended", async () => {
      await askWhileTyping("", tty);
      clock += 5_000;
      await settled();
      server.finishRun(ID, [taskEnd()]);
      if (tty) await shows(t.approvalOver());
      else await settled();
      stdin.write(`y${enter}`);
      await settled();
      await settled();
      expect(answers()).toEqual([]);
      expect(steers()).toEqual([]);
      expect(session.tasks).toEqual([]);
    });
  });

  it("goes on with an Enter right after the question is over", async () => {
    await askWhileTyping("check the do");
    await askedAgainAfter("cs\r");
    server.emit(ID, approvalDecision("allow", "c1"));
    await shows(t.approvalOver());
    stdin.write("\r");
    await shows("> Steer check the docs");
    expect(answers()).toEqual([]);
  });

  it("gives text entered at a question that is over back to the message", async () => {
    await askWhileTyping("check the do");
    clock += 5_000;
    stdin.write("cs");
    await settled();
    server.emit(ID, approvalDecision("allow", "c1"));
    await shows(t.approvalOver());
    ask("c2");
    const from = printed.length;
    stdin.write("\r");
    await shows(t.approvePrompt(), from);
    await settled();
    expect(answers("c2")).toEqual([]);
    clock += 501;
    stdin.write("n\r");
    await vi.waitFor(() => expect(answers("c2")).toEqual(["deny"]));
    expect(answers()).toEqual([]);
    await sendsLater("check the docs");
  });

  it.each([
    ["an empty line", "\n", "allow"],
    ["y", "y\n", "allow"],
    ["any other text", "go ahead\n", "allow"],
    ["n", "n\n", "deny"],
  ])("takes %s over a pipe at once", async (_name, line, decision) => {
    await askWhileTyping("", false);
    stdin.write(line);
    await vi.waitFor(() => expect(answers()).toEqual([decision]));
    expect(printed).not.toContain(t.approvalNotAnswered());
  });
});
