/**
 * Focused behavior tests for transient ~3s last-wins footer flashes that replace ONLY Row 2
 * right-side shortcuts (never displacing Row 3 telemetry stats, `allow-all` danger, or pending
 * approvals), priority over/under overlays/approvals/exit-confirm, timer cleanup, and end-to-end
 * transient-vs-persistent notices in `runTui`.
 *
 * Scenarios:
 * - Given a screen at full height (>= 21 rows), short height (16–20 rows), or compact height
 *   (< 16 rows), when `flashFooter` runs, Row 1 identity, Row 2 left signals (including waiting
 *   approvals and `allow-all` danger), and the bottom Row 3 stats remain undisplaced while Row 2
 *   right shows the transient flash, no transcript item is inserted, and shortcuts return after 3s
 *   (or immediately on `clearFooterFlash`).
 * - Given back-to-back flashes, last-wins replaces the message immediately and resets the 3-second
 *   timer so the latest flash stays visible past the earlier deadline; invalid durations fall back
 *   to the default and whitespace-only flashes are ignored.
 * - Given focused overlays (Help / Picker), inline approval, or `exit-confirm`, each takes visual
 *   priority over active or incoming flashes; adding/removing tool items and pressing `Ctrl+O`
 *   dynamically toggle the `Ctrl+O expand`/`collapse` shortcut on Row 2.
 * - Given pending flash timers, `stop()`, `suspend()`, and `dispose()` cancel timers cleanly so
 *   nothing fires after teardown; untrusted ANSI/OSC/bidi payloads are sanitized, `NO_COLOR` emits
 *   zero ANSI SGR, and `zh` renders CJK-safe flashes and shortcuts without displacing stats.
 * - Given `runTui` backed by `FakeServer`, successful `/copy` / `Ctrl+X`, pre-session model
 *   switches (`/switch-model`, `Ctrl+P`), pre-session `/thinking`, `Ctrl+S` project default save,
 *   and `/verbose` render as transient ~3s flashes on Row 2 right while keeping Row 3 stats
 *   undisplaced and keeping warnings and errors persistent in the transcript.
 */
import { stripTerminalSequences, visibleWidth, type Terminal } from "@earendil-works/pi-tui";
import { assistantText, taskBegin, taskEnd, userText } from "@prismshadow/penguin-core";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runTui } from "../src/app.js";
import {
  FOOTER_TWO_ROW_MIN_ROWS,
  createTuiScreen,
  type PenguinTuiScreen,
} from "../src/screen/index.js";
import { FakeServer } from "@prismshadow/penguin-cli-runtime/testing";

const ANSI_SGR_PATTERN = /\x1b\[[0-9;]*m/;
const SCREEN_OP_RE =
  /\x1b\[\?1049h|\x1b\[2J|\x1b\[(?:(\d+);1)?H\x1b\[2K|\x1b\[(?:(\d+);1)?H\x1b\[0?J/g;
const tEn = getMessages("en");

function stripNoticePrefix(text: string): string {
  return text.replace(/^\[[^\]]+\]\s+/, "");
}

class FakeTerminal implements Terminal {
  columns: number;
  rows: number;
  kittyProtocolActive = false;
  started = false;
  writes: string[] = [];
  private screen: string[];
  private onInput?: (data: string) => void;
  private onResize?: () => void;

  constructor(columns = 100, rows = 30) {
    this.columns = columns;
    this.rows = rows;
    this.screen = Array.from({ length: rows }, () => "");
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
    const matches = [...data.matchAll(SCREEN_OP_RE)];
    for (let i = 0; i < matches.length; i += 1) {
      const match = matches[i]!;
      const token = match[0];
      const start = match.index + token.length;
      const end = i + 1 < matches.length ? matches[i + 1]!.index : data.length;
      if (token === "\x1b[?1049h" || token === "\x1b[2J") {
        this.screen.fill("");
      } else if (token.endsWith("2K")) {
        const row = (match[1] ? Number(match[1]) : 1) - 1;
        if (row >= 0 && row < this.screen.length) {
          this.screen[row] = stripTerminalSequences(data.slice(start, end));
        }
      } else if (token.endsWith("J")) {
        const row = (match[2] ? Number(match[2]) : 1) - 1;
        this.screen.fill("", Math.max(0, row));
      }
    }
  }

  moveBy(): void {}
  hideCursor(): void {}
  showCursor(): void {}
  clearLine(): void {}
  clearFromCursor(): void {}
  clearScreen(): void {
    this.screen.fill("");
  }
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

  resize(columns: number, rows: number): void {
    this.columns = columns;
    this.rows = rows;
    this.screen = Array.from({ length: rows }, (_, i) => this.screen[i] ?? "");
    this.onResize?.();
  }

  visibleLines(): string[] {
    return [...this.screen];
  }

  visibleText(): string {
    return this.screen.join("\n");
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
  it("shows a ~3s transient flash on Row 2 right without displacing Row 3 stats, danger mode, or waiting approvals and reverts automatically", () => {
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
            approvalMode: "allow-all",
            agents: [{ id: "a1", label: "worker", waiting: true }],
            usage: {
              contextTokens: 12_000,
              contextWindow: 200_000,
              cacheHitPercent: 92,
              costUsd: 0.018,
              tps: 140,
              ttftMs: 280,
            },
          },
        },
      }),
    );
    screen.start();
    const beforeStatsRow = screen.getRenderedLines(100).at(-1)!;

    screen.flashFooter!("Copied latest assistant response (42 chars).", { tone: "success" });

    const duringFlash = screen.getRenderedLines(100);
    const [row1, row2, row3] = duringFlash.slice(-3);
    expect(stripTerminalSequences(row1!)).toContain("claude-opus-4 (anthropic)");
    // Row 2 keeps danger permission & waiting approval on left while flash replaces right shortcuts.
    expect(stripTerminalSequences(row2!)).toContain("Allow all (unsafe)");
    expect(stripTerminalSequences(row2!)).toMatch(/1 (waiting|awaiting approval)/);
    expect(row2).toContain("\x1b[32mCopied latest assistant response (42 chars).\x1b[0m");
    expect(stripTerminalSequences(row2!)).not.toContain("F1 help");
    // Row 3 global telemetry stats are completely undisplaced during the flash.
    expect(row3).toBe(beforeStatsRow);
    expect(stripTerminalSequences(row3!)).toContain("ctx12k/200k 6%");
    expect(stripTerminalSequences(row3!)).toContain("CH 92%");
    expect(stripTerminalSequences(row3!)).toContain("140 tok/s");
    expect(stripTerminalSequences(row3!)).toContain("$0.018");
    // Transcript scrollback above the composer stays completely clean.
    expect(stripTerminalSequences(duringFlash.slice(0, -6).join("\n"))).not.toContain("Copied");

    // Still present right before the 3-second boundary, then clears cleanly at 3000ms.
    vi.advanceTimersByTime(2999);
    expect(stripTerminalSequences(screen.getRenderedLines(100).at(-2)!)).toContain(
      "Copied latest assistant response (42 chars).",
    );

    vi.advanceTimersByTime(1);
    const afterExpiry = screen.getRenderedLines(100);
    const [afterRow1, afterRow2, afterRow3] = afterExpiry.slice(-3);
    expect(stripTerminalSequences(afterRow1!)).toContain("claude-opus-4 (anthropic)");
    expect(stripTerminalSequences(afterRow2!)).toContain("Allow all (unsafe)");
    expect(stripTerminalSequences(afterRow2!)).not.toContain("Copied");
    expect(stripTerminalSequences(afterRow2!)).toContain("/ commands");
    expect(stripTerminalSequences(afterRow2!).endsWith("F1 help")).toBe(true);
    expect(afterRow3).toBe(beforeStatsRow);

    // Compact height keeps danger/waiting/ctx on the left and flashes on the right, reverting on clearFooterFlash.
    term.rows = FOOTER_TWO_ROW_MIN_ROWS - 1;
    screen.flashFooter!("Saved default model.", { tone: "success" });
    const compactFlash = stripTerminalSequences(screen.getRenderedLines(100).at(-1)!);
    expect(compactFlash).toContain("Allow all!");
    expect(compactFlash).toContain("ctx6%");
    expect(compactFlash).toContain("Saved default model.");
    screen.clearFooterFlash!();
    const compactAfter = stripTerminalSequences(screen.getRenderedLines(100).at(-1)!);
    expect(compactAfter).toContain("claude-opus-4");
    expect(compactAfter).toContain("F1 help");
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
    const statsRow = screen.getRenderedLines(100).at(-1)!;

    screen.flashFooter!("First flash");
    expect(screen.getRenderedLines(100).at(-2)!.trim()).toBe("First flash");
    expect(screen.getRenderedLines(100).at(-1)).toBe(statsRow);

    // Whitespace-only flash never clobbers an active flash.
    screen.flashFooter!("   \t  ");
    expect(screen.getRenderedLines(100).at(-2)!.trim()).toBe("First flash");

    // Second flash at t=2000ms replaces immediately and resets the full 3000ms window (invalid durationMs falls back).
    vi.advanceTimersByTime(2000);
    screen.flashFooter!("Second flash wins", { durationMs: -50 });
    expect(screen.getRenderedLines(100).at(-2)!.trim()).toBe("Second flash wins");

    // Passing t=3000ms (first timer's old deadline) must NOT expire the second flash.
    vi.advanceTimersByTime(1500);
    expect(screen.getRenderedLines(100).at(-2)!.trim()).toBe("Second flash wins");

    // Expires cleanly at t=5000ms (3000ms after the second flash).
    vi.advanceTimersByTime(1500);
    expect(screen.getRenderedLines(100).at(-2)).not.toContain("Second flash");
    expect(screen.getRenderedLines(100).at(-2)!.endsWith("F1 help")).toBe(true);
    expect(screen.getRenderedLines(100).at(-1)).toBe(statsRow);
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

    // Initially no tool output -> Row 2 omits Ctrl+O.
    expect(screen.getRenderedLines(100).at(-2)).not.toContain("Ctrl+O");

    // Adding a tool item surfaces Ctrl+O expand; Ctrl+O toggles to Ctrl+O collapse; removing hides it again.
    screen.upsertItem({
      id: "tool-1",
      kind: "tool",
      name: "read_file",
      status: "done",
      output: "abc",
    });
    expect(screen.getRenderedLines(100).at(-2)).toContain("Ctrl+O expand");
    term.send("\x0f"); // Ctrl+O
    expect(screen.getRenderedLines(100).at(-2)).toContain("Ctrl+O collapse");
    screen.removeItem("tool-1");
    expect(screen.getRenderedLines(100).at(-2)).not.toContain("Ctrl+O");

    // Active flash yields to Help overlay and returns on Row 2 when Help closes before expiry.
    screen.flashFooter!("Copied reply", { durationMs: 3000 });
    expect(screen.getRenderedLines(100).at(-2)).toContain("Read-only");
    expect(screen.getRenderedLines(100).at(-2)).toContain("Copied reply");

    screen.openHelp();
    const helpFooter = screen.getRenderedLines(100).at(-1)!;
    expect(helpFooter).toContain("claude-opus-4");
    expect(helpFooter).toContain("F1 help");
    expect(helpFooter).not.toContain("Copied reply");
    screen.closeOverlay();
    expect(screen.getRenderedLines(100).at(-2)).toContain("Copied reply");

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
    const flashRow = lines.at(-2)!;
    expect(flashRow.trim()).toBe("已复制内容 第二行");
    expect(flashRow).not.toContain("\x1b");
    expect(flashRow).not.toContain("\u202e");
    // Row 3 telemetry stays present underneath.
    expect(lines.at(-1)).toContain("ctx—");
    expect(lines.at(-1)).toContain("$—");

    // suspend() clears pending flash timer; advancing past 3s produces zero terminal writes while suspended.
    screen.suspend();
    const writesWhileSuspended = term.writes.length;
    vi.advanceTimersByTime(5000);
    expect(term.writes.length).toBe(writesWhileSuspended);
    screen.resume();
    expect(screen.getRenderedLines(90).at(-2)!).toContain("F1 帮助");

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

    try {
      await settle();
      expect(term.started).toBe(true);

      const footerRows = (): readonly string[] => term.visibleLines().slice(-3);

      // 1. Pre-session model switches via Ctrl+P use last-wins ~3s flash on Row 2 right (Row 3 stats stay intact).
      const modelBNotice = stripNoticePrefix(tEn.switchModelHeld("model-b (prov-b)"));
      const modelCNotice = stripNoticePrefix(tEn.switchModelHeld("model-c (prov-c)"));
      term.send("\x10"); // Ctrl+P -> model-b
      await settle(100);
      const [modelBRow1, modelBRow2, modelBRow3] = footerRows();
      expect(modelBRow1).toContain("model-b (prov-b)");
      expect(modelBRow2).toContain(modelBNotice);
      expect(modelBRow3).toContain("ctx—");
      expect(modelBRow3).toContain("$—");
      expect(modelBRow3).not.toContain("tok/s");

      await settle(1500);
      term.send("\x10"); // Ctrl+P -> model-c (resets timer, replaces model-b flash)
      await settle(100);
      const [modelCRow1, modelCRow2, modelCRow3] = footerRows();
      expect(term.visibleText()).not.toContain("model-b (prov-b)");
      expect(modelCRow1).toContain("model-c (prov-c)");
      expect(modelCRow2).toContain(modelCNotice);
      expect(modelCRow3).toContain("ctx—");
      expect(modelCRow3).toContain("$—");

      // After 3s, the pre-session model flash vanishes via partial render and normal Row 2 shortcuts return.
      await settle(3100);
      expect(term.visibleText()).not.toContain(modelCNotice);
      expect(footerRows()[1]).toContain("Ctrl+L model");
      expect(footerRows()[1]).toContain("F1 help");

      // 2. Invalid /thinking error persists in the transcript even after a later flash expires.
      term.pasteAndSubmit("/thinking bogus");
      await settle(100);
      expect(term.visibleText()).toContain(tEn.thinkingInvalid("bogus"));

      // Pre-session /thinking high flashes transiently on Row 2 right while keeping left mode & stats intact.
      const thinkingNotice = stripNoticePrefix(tEn.thinkingHeld("high"));
      term.pasteAndSubmit("/thinking high");
      await settle(100);
      const [, thinkingRow2, thinkingRow3] = footerRows();
      expect(thinkingRow2).toContain("server default");
      expect(thinkingRow2).toContain(thinkingNotice);
      expect(thinkingRow3).toContain("ctx—");
      expect(thinkingRow3).toContain("$—");
      await settle(3100);
      expect(term.visibleText()).not.toContain(thinkingNotice);
      expect(term.visibleText()).toContain(tEn.thinkingInvalid("bogus"));

      // 3. Ctrl+S save project default flashes transiently on Row 2 right and disappears after ~3s.
      term.send("\x0c"); // Ctrl+L (opens focused on active model-c)
      await settle(100);
      term.send("\x1b[A"); // Up -> model-b
      term.send("\x13"); // Ctrl+S -> confirm default
      await settle(100);
      term.send("\r"); // confirm
      await settle(100);
      const [, defaultRow2, defaultRow3] = footerRows();
      expect(defaultRow2).toContain("Project default model set to prov-b/model-b.");
      expect(defaultRow3).toContain("ctx—");
      expect(defaultRow3).toContain("$—");
      await settle(3100);
      expect(term.visibleText()).not.toContain("Project default model set to prov-b/model-b.");

      // 4. Send a turn, then test /copy (transient flash) vs unavailable clipboard (persistent warning) and /verbose (transient).
      term.pasteAndSubmit("check status");
      await settle(150);
      expect(term.visibleText()).toContain("Everything looks clean.");

      term.pasteAndSubmit("/copy");
      await settle(100);
      expect(copied).toEqual(["Everything looks clean."]);
      const [, copyRow2, copyRow3] = footerRows();
      expect(copyRow2).toContain("Copied latest assistant response");
      expect(copyRow3).toContain("ctx—");
      await settle(3100);
      expect(term.visibleText()).not.toContain("Copied latest assistant response");

      // Clipboard unavailable emits a persistent warning in transcript (never disappears after 3s).
      clipboardFail = true;
      term.send("\x18"); // Ctrl+X
      await settle(100);
      expect(term.visibleText()).toContain("No local clipboard command found");
      await settle(3500);
      expect(term.visibleText()).toContain("No local clipboard command found");

      // /verbose flashes transiently on Row 2 right and clears after ~3s.
      const verboseNotice = stripNoticePrefix(tEn.verboseOn());
      term.pasteAndSubmit("/verbose");
      await settle(100);
      const [, verboseRow2, verboseRow3] = footerRows();
      expect(verboseRow2).toContain(verboseNotice);
      expect(verboseRow3).toContain("ctx—");
      await settle(3100);
      expect(term.visibleText()).not.toContain(verboseNotice);

      term.pasteAndSubmit("/exit");
      await settle(100);
      await done;
    } finally {
      uninstall();
    }
  });
});
