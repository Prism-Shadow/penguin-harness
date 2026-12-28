/**
 * Keys under way when an approval opens: the panel drops them for a short time, so that text
 * typed for the draft can't answer a tool call. Runs on fake timers, with the default time.
 *
 * Scenarios:
 * - Given a draft being typed, when an approval opens and a key that chooses or confirms arrives
 *   at once, then the call stays open, the choice doesn't move, and the draft and its cursor are
 *   as they were; after the time, Enter allows.
 * - Given somebody who types on without a pause, when the time has long passed, then no key of
 *   theirs answers; Enter allows after a pause.
 * - Given a key that never stops coming, when the upper limit is reached, then keys answer again.
 * - Given an approval that has just opened, when Esc or Ctrl+C arrives, then it denies at once.
 * - Given an approval that has just opened, when a paging key arrives, then the page moves.
 * - Given a second approval after an answered one, or in place of an open one, when keys arrive at
 *   once, then they don't answer the second.
 * - Given an approval that waited behind a prompt or a suspended screen, when it comes into view,
 *   then the time starts there.
 * - Given an open approval, when the time ends, then nothing on the screen changes.
 */
import type { Terminal } from "@earendil-works/pi-tui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTuiScreen, type PenguinTuiScreen, type ScreenIntent } from "../src/screen/index.js";

const PAST_GUARD_MS = 501;

class FakeTerminal implements Terminal {
  columns = 90;
  rows = 24;
  kittyProtocolActive = false;
  writes: string[] = [];
  private onInput?: (data: string) => void;

  start(onInput: (data: string) => void): void {
    this.onInput = onInput;
  }
  stop(): void {
    this.onInput = undefined;
  }
  async drainInput(): Promise<void> {}
  write(data: string): void {
    this.writes.push(data);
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
}

let term: FakeTerminal;
let screen: PenguinTuiScreen;
let decisions: string[];

beforeEach(() => {
  vi.useFakeTimers();
  term = new FakeTerminal();
  decisions = [];
  screen = createTuiScreen({
    terminal: term,
    color: false,
    spinnerIntervalMs: 0,
    onIntent: (intent: ScreenIntent) => {
      if (intent.type === "approval") decisions.push(`${intent.id}:${intent.decision}`);
    },
  });
  screen.start();
});

afterEach(async () => {
  vi.useRealTimers();
  await screen.dispose();
});

function open(id = "a", payload = "rm -rf dist"): void {
  void screen.requestApproval({ id, toolName: "exec_command", payload });
}

const shown = (): string => screen.getRenderedLines(90).join("\n");

describe("keys under way when an approval opens", () => {
  it.each([
    ["Space", " "],
    ["Enter", "\r"],
    ["y", "y"],
    ["n", "n"],
    ["an option's number", "1"],
    ["j", "j"],
    ["Down", "\x1b[B"],
    ["Tab", "\t"],
  ])("drops %s and keeps the call open and the draft as it was", (_name, key) => {
    for (const ch of "fix the  tests") term.send(ch);
    for (let i = 0; i < 6; i += 1) term.send("\x1b[D");
    open();
    const before = shown();
    expect(before).toContain("› [y] Allow");

    term.send(key);
    expect(decisions).toEqual([]);
    expect(shown()).toBe(before);
    expect(screen.getDraft()).toBe("fix the  tests");

    vi.advanceTimersByTime(PAST_GUARD_MS);
    term.send("\r");
    expect(decisions).toEqual(["a:allow"]);
    for (const ch of "UI") term.send(ch);
    expect(screen.getDraft()).toBe("fix the UI tests");
  });

  it("answers nothing for somebody who types on, until they pause", () => {
    open();
    for (const ch of "yes, and only then run it\ryy ") {
      vi.advanceTimersByTime(120);
      term.send(ch);
    }
    expect(decisions).toEqual([]);

    vi.advanceTimersByTime(PAST_GUARD_MS);
    term.send("\r");
    expect(decisions).toEqual(["a:allow"]);
  });

  it("lets keys answer again at the upper limit when a key never stops", () => {
    open();
    let heldMs = 0;
    while (decisions.length === 0 && heldMs < 20_000) {
      vi.advanceTimersByTime(30);
      heldMs += 30;
      term.send("n");
    }
    expect(decisions).toEqual(["a:deny"]);
    expect(heldMs).toBeGreaterThan(4_900);
    expect(heldMs).toBeLessThan(5_100);
  });

  it.each([
    ["Esc", "\x1b"],
    ["Ctrl+C", "\x03"],
  ])("denies at once on %s", (_name, key) => {
    open();
    term.send(key);
    expect(decisions).toEqual(["a:deny"]);
  });

  it("pages a long call at once", () => {
    open("a", Array.from({ length: 60 }, (_, i) => `line-${i}`).join("\n"));
    expect(shown()).not.toContain("line-59");
    term.send("\x1b[F");
    expect(shown()).toContain("line-59");
    expect(decisions).toEqual([]);
  });

  it("waits again for the second of two queued approvals", () => {
    open("a");
    vi.advanceTimersByTime(PAST_GUARD_MS);
    term.send("y");
    open("b");
    term.send("y");
    term.send("\r");
    expect(decisions).toEqual(["a:allow"]);

    vi.advanceTimersByTime(PAST_GUARD_MS);
    term.send("\r");
    expect(decisions).toEqual(["a:allow", "b:allow"]);
  });

  it("waits again when another approval takes the place of an open one", () => {
    open("a");
    vi.advanceTimersByTime(PAST_GUARD_MS);
    open("b");
    term.send("\r");
    expect(decisions).toEqual([]);
  });

  it("starts the time when an approval comes out from behind a prompt", async () => {
    const answer = screen.promptInput({ title: "Name" });
    open();
    vi.advanceTimersByTime(PAST_GUARD_MS);
    for (const ch of "x\r") term.send(ch);
    expect(await answer).toBe("x");
    expect(shown()).toContain("Run this command?");

    term.send("\r");
    expect(decisions).toEqual([]);
    vi.advanceTimersByTime(PAST_GUARD_MS);
    term.send("\r");
    expect(decisions).toEqual(["a:allow"]);
  });

  it("starts the time when a suspended screen comes back", async () => {
    await screen.runSuspended(() => {
      open();
      vi.advanceTimersByTime(PAST_GUARD_MS);
    });
    term.send("\r");
    expect(decisions).toEqual([]);
    vi.advanceTimersByTime(PAST_GUARD_MS);
    term.send("\r");
    expect(decisions).toEqual(["a:allow"]);
  });

  it("draws nothing when the time ends", () => {
    open();
    vi.advanceTimersByTime(100);
    const before = shown();
    const writes = term.writes.length;
    vi.advanceTimersByTime(6_000);
    expect(term.writes.length).toBe(writes);
    expect(shown()).toBe(before);
  });
});
