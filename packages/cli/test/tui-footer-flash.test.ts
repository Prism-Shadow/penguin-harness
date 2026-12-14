/**
 * Focused behavior tests for contextual two-row footer wiring, transient ~3s last-wins footer
 * flashes, priority over/under overlays/approvals/exit-confirm, timer cleanup, and end-to-end
 * transient-vs-persistent notices in `runTui`.
 *
 * Scenarios:
 * - Given a screen at two-row height (`>= FOOTER_TWO_ROW_MIN_ROWS`) or compact height (`<= 24`),
 *   when `flashFooter` runs, row 1 metadata stays stable while row 2 (or the compact line) displays
 *   the transient flash, no transcript item is inserted, and the footer reverts to normal hints
 *   after the 3-second default timeout (or immediately on `clearFooterFlash`).
 * - Given back-to-back flashes, last-wins replaces the message immediately and resets the 3-second
 *   timer so the latest flash stays visible past the earlier deadline; invalid durations fall back
 *   to the default and whitespace-only flashes are ignored.
 * - Given focused overlays (Help / Picker), inline approval, or `exit-confirm`, each takes visual
 *   priority over active or incoming flashes; adding/removing tool items and pressing `Ctrl+O`
 *   dynamically toggle the `Ctrl+O expand`/`collapse` hint on row 2.
 * - Given pending flash timers, `stop()`, `suspend()`, and `dispose()` cancel timers cleanly so
 *   nothing fires after teardown; untrusted ANSI/OSC/bidi payloads are sanitized, `NO_COLOR` emits
 *   zero ANSI SGR, and `zh` renders CJK-safe flashes and hints.
 * - Given `runTui` backed by `FakeServer`, successful `/copy` / `Ctrl+X`, pre-session model
 *   switches (`/switch-model`, `Ctrl+P`), pre-session `/thinking`, `Ctrl+S` project default save,
 *   and `/verbose` render as transient ~3s footer flashes that clear after expiry without leaving
 *   permanent transcript clutter, while warnings and errors remain persistent in the transcript.
 */
import { stripTerminalSequences, visibleWidth, type Terminal } from "@earendil-works/pi-tui";
import { assistantText, taskBegin, taskEnd, userText } from "@prismshadow/penguin-core";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runTui } from "../src/tui/app.js";
import {
  FOOTER_TWO_ROW_MIN_ROWS,
  createTuiScreen,
  type PenguinTuiScreen,
} from "../src/tui/screen/index.js";
import { FakeServer } from "./fake-server.js";

const ANSI_SGR_PATTERN = /\x1b\[[0-9;]*m/;
const tEn = getMessages("en");

class FakeTerminal implements Terminal {
  columns: number;
  rows: number;
  kittyProtocolActive = false;
  started = false;
  writes: string[] = [];
  private onInput?: (data: string) => void;
  private onResize?: () => void;

  constructor(columns = 100, rows = 30) {
    this.columns = columns;
    this.rows = rows;
  }

  start(onInput: (data: string) => void, onResize?: () => void): void {
    this.started = true;
    this.onInput = onInput;
    this.onResize = onResize;
  }

  stop(): void {
    this.started = false;
    this.onInput = undefined;
    this.onResize = undefined;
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

  type(text: string): void {
    for (const ch of text) this.send(ch);
  }

  pasteAndSubmit(text: string): void {
    this.send(`\x1b[200~${text}\x1b[201~`);
    this.send("\r");
  }

  mark(): number {
    return this.writes.length;
  }

  plainSince(offset: number): string {
    return stripTerminalSequences(this.writes.slice(offset).join(""));
  }

  resize(columns: number, rows: number): void {
    this.columns = columns;
    this.rows = rows;
    this.onResize?.();
  }

  lastFrameLines(): string[] {
    const raw = this.writes.join("");
    const startMarker = "\x1b[?2026h";
    const endMarker = "\x1b[?2026l";
    const startIdx = raw.lastIndexOf(startMarker);
    const endIdx = startIdx === -1 ? -1 : raw.indexOf(endMarker, startIdx + startMarker.length);
    const payload =
      startIdx !== -1 && endIdx !== -1 ? raw.slice(startIdx + startMarker.length, endIdx) : raw;
    return stripTerminalSequences(payload).split("\r\n");
  }
}

const activeScreens: PenguinTuiScreen[] = [];

function trackScreen(screen: PenguinTuiScreen): PenguinTuiScreen {
  activeScreens.push(screen);
  return screen;
}

afterEach(async () => {
  while (activeScreens.length > 0) {
    await activeScreens.pop()!.dispose();
  }
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("TUI footer flash lifecycle, priority, and contextual hint wiring", () => {
  it("shows a ~3s transient flash on row 2 (or compact row 1) without adding transcript entries and reverts automatically", () => {
    vi.useFakeTimers();
    const term = new FakeTerminal(100, FOOTER_TWO_ROW_MIN_ROWS + 5);
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: true,
        initialState: {
          footer: {
            agent: "default",
            model: "claude-opus-4 (anthropic)",
            workspace: "/Users/dev/wt/tui",
            approvalMode: "read-only",
            usage: { contextTokens: 12_000, contextWindow: 200_000 },
          },
        },
      }),
    );
    screen.start();

    screen.flashFooter!("Copied latest assistant response (42 chars).", { tone: "success" });

    const duringFlash = screen.getRenderedLines(100);
    const [row1, row2, row3] = duringFlash.slice(-3);
    expect(stripTerminalSequences(row1!)).toContain("claude-opus-4 (anthropic)");
    expect(stripTerminalSequences(row2!)).toContain("Read-only");
    expect(stripTerminalSequences(row2!)).toContain("ctx 12k/200k (6%)");
    expect(row3).toContain("\x1b[32mCopied latest assistant response (42 chars).\x1b[0m");
    // Transcript scrollback above the composer stays completely clean.
    expect(stripTerminalSequences(duringFlash.slice(0, -6).join("\n"))).not.toContain("Copied");

    // Still present right before the 3-second boundary, then clears cleanly at 3000ms.
    vi.advanceTimersByTime(2999);
    expect(stripTerminalSequences(screen.getRenderedLines(100).at(-1)!)).toContain(
      "Copied latest assistant response (42 chars).",
    );

    vi.advanceTimersByTime(1);
    const afterExpiry = screen.getRenderedLines(100);
    const [afterRow1, afterRow2, afterRow3] = afterExpiry.slice(-3);
    expect(stripTerminalSequences(afterRow1!)).toContain("claude-opus-4 (anthropic)");
    expect(stripTerminalSequences(afterRow2!)).toContain("Read-only");
    expect(stripTerminalSequences(afterRow2!)).toContain("ctx 12k/200k (6%)");
    expect(stripTerminalSequences(afterRow3!)).not.toContain("Copied");
    expect(stripTerminalSequences(afterRow3!)).toContain("/ commands");
    expect(stripTerminalSequences(afterRow3!).endsWith("F1 help")).toBe(true);

    // Compact height replaces the single footer line and reverts on clearFooterFlash.
    term.rows = FOOTER_TWO_ROW_MIN_ROWS - 1;
    screen.flashFooter!("Saved default model.", { tone: "success" });
    expect(stripTerminalSequences(screen.getRenderedLines(100).at(-1)!)).toBe(
      "  Saved default model.",
    );
    screen.clearFooterFlash!();
    expect(stripTerminalSequences(screen.getRenderedLines(100).at(-1)!)).toContain("claude-opus-4");
  });

  it("applies last-wins replacement with timer reset and ignores blank flashes or invalid durations", () => {
    vi.useFakeTimers();
    const term = new FakeTerminal(100, FOOTER_TWO_ROW_MIN_ROWS + 5);
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        initialState: {
          footer: { agent: "default", model: "gpt-5" },
        },
      }),
    );
    screen.start();

    screen.flashFooter!("First flash");
    expect(screen.getRenderedLines(100).at(-1)).toBe("  First flash");

    // Whitespace-only flash never clobbers an active flash.
    screen.flashFooter!("   \t  ");
    expect(screen.getRenderedLines(100).at(-1)).toBe("  First flash");

    // Second flash at t=2000ms replaces immediately and resets the full 3000ms window (invalid durationMs falls back).
    vi.advanceTimersByTime(2000);
    screen.flashFooter!("Second flash wins", { durationMs: -50 });
    expect(screen.getRenderedLines(100).at(-1)).toBe("  Second flash wins");

    // Passing t=3000ms (first timer's old deadline) must NOT expire the second flash.
    vi.advanceTimersByTime(1500);
    expect(screen.getRenderedLines(100).at(-1)).toBe("  Second flash wins");

    // Expires cleanly at t=5000ms (3000ms after the second flash).
    vi.advanceTimersByTime(1500);
    expect(screen.getRenderedLines(100).at(-1)).not.toContain("Second flash");
    expect(screen.getRenderedLines(100).at(-1)!.endsWith("F1 help")).toBe(true);
  });

  it("prioritizes overlays, inline approvals, and exit-confirm over flashes and wires Ctrl+O/Esc hints dynamically", async () => {
    vi.useFakeTimers();
    const term = new FakeTerminal(100, FOOTER_TWO_ROW_MIN_ROWS + 5);
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        initialState: {
          footer: { agent: "default", model: "claude-opus-4", approvalMode: "read-only" },
        },
      }),
    );
    screen.start();

    // Initially no tool output -> row 2 omits Ctrl+O.
    expect(screen.getRenderedLines(100).at(-1)).not.toContain("Ctrl+O");

    // Adding a tool item surfaces Ctrl+O expand; Ctrl+O toggles to Ctrl+O collapse; removing hides it again.
    screen.upsertItem({
      id: "tool-1",
      kind: "tool",
      name: "read_file",
      status: "done",
      output: "abc",
    });
    expect(screen.getRenderedLines(100).at(-1)).toContain("Ctrl+O expand");
    term.send("\x0f"); // Ctrl+O
    expect(screen.getRenderedLines(100).at(-1)).toContain("Ctrl+O collapse");
    screen.removeItem("tool-1");
    expect(screen.getRenderedLines(100).at(-1)).not.toContain("Ctrl+O");

    // Active flash yields to Help overlay and returns when Help closes before expiry.
    screen.flashFooter!("Copied reply", { durationMs: 3000 });
    expect(screen.getRenderedLines(100).at(-1)).toBe("  Copied reply");

    screen.openHelp();
    const helpFooter = screen.getRenderedLines(100).at(-1)!;
    expect(helpFooter).toContain("claude-opus-4");
    expect(helpFooter).toContain("F1 help");
    expect(helpFooter).not.toContain("Copied reply");
    screen.closeOverlay();
    expect(screen.getRenderedLines(100).at(-1)).toBe("  Copied reply");

    // Picker overlay also suppresses active or incoming flash.
    const pickerPromise = screen.openPicker({
      title: "Pick one",
      items: [{ id: "a", label: "Alpha", value: "a" }],
    });
    screen.flashFooter!("Should stay hidden under picker");
    const pickerFooter = screen.getRenderedLines(100).at(-1)!;
    expect(pickerFooter).toContain("claude-opus-4");
    expect(pickerFooter).not.toContain("Should stay hidden");
    term.send("\x1b");
    await pickerPromise;

    // Exit-confirm takes priority over active or incoming flash.
    screen.flashFooter!("Should yield to exit confirm");
    term.send("\x03"); // idle Ctrl+C arms exit-confirm
    expect(screen.getRenderedLines(100).at(-1)).toBe("  Press Ctrl+C again to leave");
    screen.flashFooter!("Still yields to exit confirm");
    expect(screen.getRenderedLines(100).at(-1)).toBe("  Press Ctrl+C again to leave");
    term.send("\x1b"); // Esc disarms exit-confirm

    // Inline approval replaces bottom chrome completely (no flash leakage).
    screen.setApproval({ id: "ap-1", toolName: "exec_command", payload: "ls" });
    screen.flashFooter!("Hidden under approval");
    const approvalLines = screen.getRenderedLines(100).join("\n");
    expect(approvalLines).toContain("ls");
    expect(approvalLines).not.toContain("Hidden under approval");
    screen.clearApproval();
  });

  it("clears pending timers on stop, suspend, and dispose, sanitizes untrusted sequences, and honors NO_COLOR and zh", async () => {
    vi.useFakeTimers();
    const term = new FakeTerminal(90, FOOTER_TWO_ROW_MIN_ROWS + 5);
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        locale: "zh",
        env: { NO_COLOR: "1" },
        initialState: {
          footer: {
            agent: "代码助手",
            model: "deepseek-v4-pro",
            workspace: "/Users/dev/我的项目/app",
          },
        },
      }),
    );
    screen.start();

    screen.flashFooter!("\x1b]0;spoof\x07\x1b[31m已复制\u202e内容\r\n第二行");
    const lines = screen.getRenderedLines(90);
    for (const line of lines) {
      expect(line).not.toMatch(ANSI_SGR_PATTERN);
      expect(visibleWidth(line)).toBeLessThanOrEqual(90);
    }
    const flashRow = lines.at(-1)!;
    expect(flashRow).toBe("  已复制内容 第二行");
    expect(flashRow).not.toContain("\x1b");
    expect(flashRow).not.toContain("\u202e");

    // suspend() clears pending flash timer; advancing past 3s produces zero terminal writes while suspended.
    screen.suspend();
    const writesWhileSuspended = term.writes.length;
    vi.advanceTimersByTime(5000);
    expect(term.writes.length).toBe(writesWhileSuspended);
    screen.resume();
    expect(screen.getRenderedLines(90).at(-1)!).toContain("F1 帮助");

    // stop() and dispose() also clear pending flash timers cleanly without post-teardown writes.
    screen.flashFooter!("临时提示");
    screen.stop();
    const writesAfterStop = term.writes.length;
    vi.advanceTimersByTime(5000);
    expect(term.writes.length).toBe(writesAfterStop);

    screen.start();
    screen.flashFooter!("清理前提示");
    await screen.dispose();
    // Flashing after dispose is a safe no-op that never arms a timer.
    screen.flashFooter!("释放后忽略");
    const writesAfterDispose = term.writes.length;
    vi.advanceTimersByTime(5000);
    expect(term.writes.length).toBe(writesAfterDispose);
  });
});

describe("runTui end-to-end transient footer flashes vs persistent warnings and errors", () => {
  it("flashes pre-session switches, Ctrl+S saved default, /copy, and /verbose transiently (~3s) while keeping warnings and errors persistent", async () => {
    vi.useFakeTimers();
    const server = new FakeServer();
    server.defaultModel = { provider: "prov-a", modelId: "model-a" };
    server.projectModels = [
      {
        provider: "prov-a",
        modelId: "model-a",
        effective: { apiKeySource: "provider" },
        isDefault: true,
      },
      {
        provider: "prov-b",
        modelId: "model-b",
        effective: { apiKeySource: "provider" },
      },
      {
        provider: "prov-c",
        modelId: "model-c",
        effective: { apiKeySource: "provider" },
      },
    ];
    server.onTask = () => [
      taskBegin(),
      userText("check status"),
      assistantText("Everything looks clean."),
      taskEnd(),
    ];
    const uninstall = server.install();

    const baseFetch = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(
        typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
      );
      if (
        (init?.method ?? "GET").toUpperCase() === "PUT" &&
        url.pathname === "/api/projects/default_project/models/default"
      ) {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          provider: string;
          modelId: string;
        };
        server.defaultModel = body;
        return new Response(JSON.stringify({ defaultModel: body }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return await baseFetch(input as Parameters<typeof fetch>[0], init);
    });

    const term = new FakeTerminal(110, 30);
    let clipboardFail = false;
    const copied: string[] = [];

    const done = runTui({ approvalMode: "allow-all", verbose: false }, tEn, {
      terminal: term,
      out: { write: () => true },
      color: false,
      spinnerIntervalMs: 0,
      processHooks: false,
      sessionAction: {
        clipboard: {
          platform: "darwin",
          spawn: (_cmd, _args, options) => {
            if (clipboardFail) {
              const err = Object.assign(new Error("missing"), { code: "ENOENT" });
              return {
                pid: 0,
                output: [null, "", ""],
                stdout: "",
                stderr: "",
                status: null,
                signal: null,
                error: err,
              };
            }
            copied.push(String(options.input ?? ""));
            return {
              pid: 1,
              output: [null, "", ""],
              stdout: "",
              stderr: "",
              status: 0,
              signal: null,
            };
          },
        },
      },
    });

    const settle = async (ms = 50): Promise<void> => {
      await vi.advanceTimersByTimeAsync(ms);
    };

    const fullScreenText = async (): Promise<string> => {
      // Trigger a full-screen redraw via a 1-col resize so differential patches don't hide unchanged transcript rows.
      const prevCols = term.columns;
      term.resize(prevCols === 110 ? 109 : 110, term.rows);
      await settle(50);
      return term.lastFrameLines().join("\n");
    };

    try {
      await settle();
      expect(term.started).toBe(true);

      // 1. Pre-session model switches via Ctrl+P use last-wins ~3s footer flash (no permanent transcript notice).
      term.send("\x10"); // Ctrl+P -> model-b
      await settle(100);
      expect(term.lastFrameLines().at(-1)).toContain(tEn.switchModelHeld("model-b (prov-b)"));

      await settle(1500);
      term.send("\x10"); // Ctrl+P -> model-c (resets timer, replaces model-b flash)
      await settle(100);
      expect(term.lastFrameLines().at(-1)).toContain(tEn.switchModelHeld("model-c (prov-c)"));
      expect(await fullScreenText()).not.toContain("model-b (prov-b)");

      // After 3s, the pre-session model flash vanishes and normal row-2 hints return.
      await settle(3100);
      const afterModelScreen = await fullScreenText();
      expect(afterModelScreen).not.toContain(tEn.switchModelHeld("model-c (prov-c)"));
      expect(term.lastFrameLines().at(-1)).toContain("Ctrl+L model");
      expect(term.lastFrameLines().at(-1)).toContain("F1 help");

      // 2. Invalid /thinking error persists in the transcript even after a later flash expires.
      term.pasteAndSubmit("/thinking bogus");
      await settle(100);
      expect(await fullScreenText()).toContain(tEn.thinkingInvalid("bogus"));

      // Pre-session /thinking high flashes transiently while keeping the earlier error persistent.
      term.pasteAndSubmit("/thinking high");
      await settle(100);
      expect(term.lastFrameLines().at(-1)).toContain(tEn.thinkingHeld("high"));
      await settle(3100);
      const afterThinkingScreen = await fullScreenText();
      expect(afterThinkingScreen).not.toContain(tEn.thinkingHeld("high"));
      expect(afterThinkingScreen).toContain(tEn.thinkingInvalid("bogus"));

      // 3. Ctrl+S save project default flashes transiently and disappears after ~3s.
      term.send("\x0c"); // Ctrl+L (opens focused on active model-c)
      await settle(100);
      term.send("\x1b[A"); // Up -> model-b
      term.send("\x13"); // Ctrl+S -> confirm default
      await settle(100);
      term.send("\r"); // confirm
      await settle(100);
      expect(term.lastFrameLines().at(-1)).toContain(
        "Project default model set to prov-b/model-b.",
      );
      await settle(3100);
      expect(await fullScreenText()).not.toContain("Project default model set to prov-b/model-b.");

      // 4. Send a turn, then test /copy (transient flash) vs unavailable clipboard (persistent warning) and /verbose (transient).
      term.pasteAndSubmit("check status");
      await settle(150);
      expect(await fullScreenText()).toContain("Everything looks clean.");

      term.pasteAndSubmit("/copy");
      await settle(100);
      expect(copied).toEqual(["Everything looks clean."]);
      expect(term.lastFrameLines().at(-1)).toContain("Copied latest assistant response");
      await settle(3100);
      expect(await fullScreenText()).not.toContain("Copied latest assistant response");

      // Clipboard unavailable emits a persistent warning in transcript (never disappears after 3s).
      clipboardFail = true;
      term.send("\x18"); // Ctrl+X
      await settle(100);
      expect(await fullScreenText()).toContain("No local clipboard command found");
      await settle(3500);
      expect(await fullScreenText()).toContain("No local clipboard command found");

      // /verbose flashes transiently and clears after ~3s.
      term.pasteAndSubmit("/verbose");
      await settle(100);
      expect(term.lastFrameLines().at(-1)).toContain(tEn.verboseOn());
      await settle(3100);
      expect(await fullScreenText()).not.toContain(tEn.verboseOn());

      term.pasteAndSubmit("/exit");
      await settle(100);
      await done;
    } finally {
      uninstall();
    }
  });
});
