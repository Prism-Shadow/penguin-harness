/**
 * chat: text typed for a message never answers an approval question. Drives the real REPL on a
 * fake terminal (raw mode, bracketed paste) or over a pipe against the in-process fake server;
 * only the clock behind the question's first moment is faked.
 *
 * - Given a message half typed when the question appears, when its rest and Enter follow, then
 *   the call is neither allowed nor denied, the chat says so and asks again, Enter allows, and
 *   the whole message is back in the input line.
 * - Given such a message, when only Enter follows, however late, then it isn't an answer either;
 *   `y` entered after the first moment is one.
 * - Given nothing typed before, when Enter or `y` comes in the question's first moment, then the
 *   question is asked again and nothing is left in the input line.
 * - Given a question that is read first, when a line of message text is entered, then it goes to
 *   the message and the question is asked again; Enter allows.
 * - Given a paste at the question, then it waits for the message and the question is asked again.
 * - Given the question's first moment, when `n` is entered or Ctrl-C pressed, then it denies at
 *   once and the half-typed message comes back.
 * - Given a pipe, when any line follows the question at once, then it answers as it always did.
 */
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";
import { taskBegin, toolCall, userText } from "@prismshadow/penguin-core";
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
  server.emitServerEvent(ID, {
    type: "approval_request",
    toolCall: toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId: "c1" }),
  });
  await shows(t.approvePrompt());
}

const answers = (): unknown[] =>
  server.requests
    .filter((r) => r.path.endsWith("/approvals/c1"))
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
    stdin.write("\r");
    await vi.waitFor(() => expect(steers()).toEqual(["check the docs"]));
  });

  it("puts the rest where the cursor stood", async () => {
    await askWhileTyping("check docs\x1b[D\x1b[D\x1b[D\x1b[D");
    await askedAgainAfter("the \r");
    await answerLater("\r", "allow");
    stdin.write("\r");
    await vi.waitFor(() => expect(steers()).toEqual(["check the docs"]));
  });

  it("doesn't take the Enter that was to send the message, however late", async () => {
    await askWhileTyping("check the docs");
    clock += 60_000;
    await askedAgainAfter("\r");
    await answerLater("\r", "allow");
    stdin.write("\r");
    await vi.waitFor(() => expect(steers()).toEqual(["check the docs"]));
  });

  it("takes y once the question has been there for a moment", async () => {
    await askWhileTyping("check the docs");
    await answerLater("y\r", "allow");
    await shows("> Steer check the docs");
  });

  it.each([
    ["Enter", "\r"],
    ["y", "y\r"],
  ])("asks again after %s in the first moment and keeps nothing", async (_name, keys) => {
    await askWhileTyping("");
    clock += 499;
    await askedAgainAfter(keys);
    // The question that comes again has a first moment of its own.
    await askedAgainAfter(keys);
    await answerLater("\r", "allow");
    stdin.write("next\r");
    await vi.waitFor(() => expect(steers()).toEqual(["next"]));
  });

  it("gives message text entered at a question read before back to the message", async () => {
    await askWhileTyping("");
    clock += 5_000;
    await askedAgainAfter("also fix the docs\r");
    await askedAgainAfter("and the tests\r");
    await answerLater("y\r", "allow");
    stdin.write("\r");
    await vi.waitFor(() => expect(steers()).toEqual(["also fix the docs and the tests"]));
  });

  it("keeps a paste for the message", async () => {
    await askWhileTyping("");
    await askedAgainAfter("\x1b[200~first\nsecond\x1b[201~");
    await answerLater("\r", "allow");
    stdin.write("\r");
    await vi.waitFor(() => expect(steers()).toEqual(["first\nsecond"]));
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
