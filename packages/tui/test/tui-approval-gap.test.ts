/**
 * runTui: the time between two queued approvals, while the first answer is on its way to the
 * server. The fake server holds that answer until the test lets it go.
 *
 * - Given a half-written draft and two queued approvals, when the first is answered with a double
 *   Enter, then the draft isn't sent, and the second approval opens with the draft kept.
 * - Given the same, when the answer fails, then the second approval opens and nothing was sent.
 * - Given the same, when the server never replies, then the composer comes back with the draft.
 * - Given the same, when the second approval is decided elsewhere meanwhile, then the composer
 *   comes back at once.
 * - Given one approval only, when it is answered, then the composer is back before the reply.
 */
import type { Terminal } from "@earendil-works/pi-tui";
import { stripTerminalSequences } from "@earendil-works/pi-tui";
import {
  approvalDecision,
  taskBegin,
  toolCall,
  userText,
  type AmspRecord,
  type ToolCallPayload,
} from "@prismshadow/penguin-core";
import { FakeServer, type FakeSessionState } from "@prismshadow/penguin-cli-runtime/testing";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runTui } from "../src/app.js";

const ID = "session-2026-12-14-02-00-00-abcd1234";
const DRAFT = "check the do";

class FakeTerminal implements Terminal {
  columns = 90;
  rows = 24;
  kittyProtocolActive = false;
  output = "";
  private onInput?: (data: string) => void;

  start(onInput: (data: string) => void): void {
    this.onInput = onInput;
  }
  stop(): void {
    this.onInput = undefined;
  }
  async drainInput(): Promise<void> {}
  write(data: string): void {
    this.output += data;
  }
  moveBy(): void {}
  hideCursor(): void {}
  showCursor(): void {}
  clearLine(): void {}
  clearFromCursor(): void {}
  clearScreen(): void {}
  setTitle(): void {}
  setProgress(): void {}
  setProgramStatus(): void {}

  send(data: string): void {
    this.onInput?.(data);
  }
  type(text: string): void {
    for (const ch of text) this.send(ch);
  }
  async shows(text: string, from = 0, timeout = 1_000): Promise<void> {
    await vi.waitFor(
      () => expect(stripTerminalSequences(this.output.slice(from))).toContain(text),
      { timeout },
    );
  }
}

const command = (n: number): AmspRecord<ToolCallPayload> =>
  toolCall({ name: "exec_command", arguments: `{"cmd":"step-${n}"}`, toolCallId: `c${n}` });

let server: FakeServer;
let uninstall: () => void;
let session: FakeSessionState;
let term: FakeTerminal;
let done: Promise<void>;
/** Lets the first answer reach the server, or breaks its connection. */
let letGo: { reply: () => void; fail: () => void };

/** Starts the TUI on a running Session with a half-written draft and `count` open approvals. */
async function start(count: number): Promise<void> {
  const calls = Array.from({ length: count }, (_, i) => command(i + 1));
  server.liveRun = [taskBegin(), userText("go"), ...calls];
  session = server.addSession({ sessionId: ID, status: "running" });
  term = new FakeTerminal();
  done = runTui({ approvalMode: "always-ask", verbose: false, resume: ID }, getMessages("en"), {
    terminal: term,
    color: false,
    spinnerIntervalMs: 0,
    approvalGuardMs: 0,
    processHooks: false,
  });
  await term.shows("Running...");
  term.type(DRAFT);
  for (const call of calls) {
    server.emitServerEvent(ID, { type: "approval_request", toolCall: call });
  }
  await term.shows("Run this command?");
}

const answered = (id: string): boolean =>
  server.requests.some((r) => r.path.endsWith(`/approvals/${id}`));
const steers = (): string[] => session.steers.map((b) => String(b.text));

beforeEach(() => {
  server = new FakeServer();
  uninstall = server.install();
  const direct = globalThis.fetch;
  let held = false;
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!held && url.endsWith("/approvals/c1")) {
      held = true;
      const response = await direct(input, init);
      return new Promise<Response>((resolve, reject) => {
        letGo = {
          reply: () => resolve(response),
          fail: () => reject(new TypeError("fetch failed")),
        };
      });
    }
    return direct(input, init);
  });
});

afterEach(async () => {
  letGo.reply();
  // Whatever is open is closed first: `/exit` is a line of the composer.
  while (term.output.length > 0) {
    const before = term.output.length;
    term.send("\x1b[200~/exit\x1b[201~");
    term.send("\r");
    const left = await Promise.race([
      done.then(() => true),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 30)),
    ]);
    if (left) break;
    if (term.output.length === before) term.send("\x1b");
  }
  vi.unstubAllGlobals();
  uninstall();
  vi.restoreAllMocks();
});

describe("runTui: between two queued approvals", () => {
  it("doesn't send a half-written draft on a double Enter, and keeps it", async () => {
    await start(2);
    term.send("\r");
    await vi.waitFor(() => expect(answered("c1")).toBe(true));
    const from = term.output.length;
    term.send("\r");
    letGo.reply();
    await term.shows("step-2", from);
    expect(steers()).toEqual([]);
    expect(answered("c2")).toBe(false);

    term.send("\r");
    await vi.waitFor(() => expect(answered("c2")).toBe(true));
    term.type("cs\r");
    await vi.waitFor(() => expect(steers()).toEqual([`${DRAFT}cs`]));
  });

  it("opens the second approval when the first answer fails", async () => {
    await start(2);
    term.send("\r");
    await vi.waitFor(() => expect(answered("c1")).toBe(true));
    const from = term.output.length;
    term.send("\r");
    letGo.fail();
    await term.shows("step-2", from);
    expect(steers()).toEqual([]);
  });

  it("gives the composer back when the server never replies", async () => {
    await start(2);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      term.send("\r");
      await vi.waitFor(() => expect(answered("c1")).toBe(true));
      term.send("\r");
      expect(steers()).toEqual([]);
      await vi.advanceTimersByTimeAsync(1_100);
      term.type("cs\r");
      await vi.waitFor(() => expect(steers()).toEqual([`${DRAFT}cs`]));
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives the composer back once the second is decided elsewhere", async () => {
    await start(2);
    term.send("\r");
    await vi.waitFor(() => expect(answered("c1")).toBe(true));
    const from = term.output.length;
    server.emit(ID, approvalDecision("allow", "c2"));
    // Well before the time after which it comes back in any case.
    await term.shows(DRAFT, from, 500);
    term.type("cs\r");
    await vi.waitFor(() => expect(steers()).toEqual([`${DRAFT}cs`]));
  });

  it("gives the composer back at once after the only approval", async () => {
    await start(1);
    term.send("\r");
    await vi.waitFor(() => expect(answered("c1")).toBe(true));
    term.type("cs\r");
    await vi.waitFor(() => expect(steers()).toEqual([`${DRAFT}cs`]));
  });
});
