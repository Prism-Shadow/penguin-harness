/**
 * Behavior tests for per-turn elapsed timing on the active work line (`ActivityBar`)
 * and subtle localized duration separators before final answers for long turns only.
 *
 * Scenarios:
 * - Given an active turn with a server-backed start anchor, when rendered on `ActivityBar` as
 *   time advances (0s, 12s, 1m5s, 1h1m5s), then elapsed appears next to the localized interrupt
 *   hint (`Esc to interrupt` / `Esc 中断`) with no middle dots, respects `NO_COLOR`, drops hint
 *   or elapsed whole on narrow/CJK widths without overflow, and omits elapsed when timing is
 *   absent or non-finite.
 * - Given a multi-turn conversation (long Turn 1 with intermediate pre-tool narration, short
 *   Turn 2 where cumulative session time exceeds the threshold, and long Turn 3 with thinking),
 *   when projected and rendered in EN/ZH and `NO_COLOR`, then only the long turns emit one muted
 *   separator directly before their final answer (never before pre-tool text or short turns),
 *   working cleanly with thinking collapsed and revealed.
 * - Given turns that abort mid-tool or mid-stream, hit fatal LLM errors or exhausted retries,
 *   leave an unclosed `task_begin` in idle history, or carry missing/invalid timestamps, then no
 *   duration separator or fake active elapsed is fabricated.
 * - Given live settlement (`task_end` + `task_state: idle` + `endTask`), repeated `loadHistory`
 *   replays, legacy traces without `task_begin`/`task_end` (including `--tail`, steering, and
 *   background notices), and mid-run reattach under client/server clock skew (including active
 *   subagent records), then active elapsed starts from the server-proven span without clock-skew
 *   inflation and settled turns never duplicate duration separators.
 * - Given multi-round goal runs, mid-turn compaction with context rotation, and manual `/compact`,
 *   then goal rounds reset per-turn elapsed while keeping goal detail, mid-turn compaction keeps
 *   one continuous turn timer, and manual compaction shows elapsed without a final-answer divider.
 * - Given end-to-end `runTui` sessions (EN and ZH, `NO_COLOR`) running a long turn, a second
 *   short turn, and `--resume` mid-run reattach, then live per-turn elapsed updates cleanly on the
 *   active work line, resets per turn (never session cumulative), and renders each long turn's
 *   separator exactly once without duplicates on reattach.
 */
import { stripTerminalSequences, visibleWidth, type Terminal } from "@earendil-works/pi-tui";
import {
  abortEvent,
  assistantText,
  buildBackgroundTaskDoneMessage,
  buildContextSummaryText,
  compactionBegin,
  compactionEnd,
  hookEvent,
  imageUrlMessage,
  partialText,
  partialThinking,
  requestBegin,
  requestEnd,
  sessionMeta,
  taskBegin,
  taskEnd,
  thinkingMessage,
  tokenUsage,
  toolCall,
  toolCallOutput,
  userSteeringText,
  userText,
  withOrigin,
  type AmspRecord,
} from "@prismshadow/penguin-core";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Transcript } from "@prismshadow/penguin-cli-runtime/transcript";
import { runTui } from "../src/app.js";
import { getTuiCopy } from "../src/copy.js";
import { projectActivity, projectTranscriptItems } from "../src/projection.js";
import { ActivityBar } from "../src/screen/composer.js";
import { getScreenCopy } from "../src/screen/copy.js";
import { createTuiScreen } from "../src/screen/index.js";
import { createScreenTheme } from "../src/screen/theme.js";
import { TranscriptView } from "../src/screen/transcript.js";
import { FakeServer } from "@prismshadow/penguin-cli-runtime/testing";

const ANSI_SGR_RE = /\x1b\[[0-9;]*m/;
const NON_RESET_SGR_RE = /\x1b\[(?:0;)*[1-9][0-9;]*m/;
const SESSION_ID = "session-2026-12-14-10-00-00-abcd1234";

function at<M extends { timestamp: string }>(ts: string, msg: M): M {
  return { ...msg, timestamp: ts };
}

function isoAt(baseMs: number, offsetSec: number): string {
  return new Date(baseMs + offsetSec * 1000).toISOString();
}

function usageRecord(reqTotal: number, sessTotal: number) {
  return tokenUsage(
    { cache_read: 0, cache_write: sessTotal, output: 100, total: sessTotal },
    { cache_read: 0, cache_write: reqTotal, output: 100, total: reqTotal },
  );
}

function countOccurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

class FakeTerminal implements Terminal {
  columns: number;
  rows: number;
  kittyProtocolActive = false;
  started = false;
  writes: string[] = [];
  private onInput?: (data: string) => void;

  constructor(columns = 100, rows = 30) {
    this.columns = columns;
    this.rows = rows;
  }

  start(onInput: (data: string) => void): void {
    this.started = true;
    this.onInput = onInput;
  }

  stop(): void {
    this.started = false;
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

  pasteAndSubmit(text: string): void {
    this.send(`\x1b[200~${text}\x1b[201~`);
    this.send("\r");
  }

  mark(): number {
    return this.writes.length;
  }

  plainOutput(): string {
    return stripTerminalSequences(this.writes.join(""));
  }

  outputSince(offset: number): string {
    return stripTerminalSequences(this.writes.slice(offset).join(""));
  }
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("ActivityBar per-turn elapsed display", () => {
  it("renders ticking per-turn elapsed next to localized interrupt hints, respects NO_COLOR and CJK widths, and omits untimed states", () => {
    vi.useFakeTimers();
    const t0 = Date.parse("2026-12-14T12:00:00.000Z");
    vi.setSystemTime(t0);

    let renders = 0;
    const enCopy = getScreenCopy("en");
    const zhCopy = getScreenCopy("zh");
    const colorBar = new ActivityBar(
      createScreenTheme(true),
      enCopy,
      () => {
        renders += 1;
      },
      100,
    );
    colorBar.setScreenRunning(true);

    // Without a server timing anchor, no fake duration is emitted.
    colorBar.update({ status: "running" }, enCopy);
    const untimed = stripTerminalSequences(colorBar.render(80)[0]!);
    expect(untimed).toContain("Running...");
    expect(untimed).toContain("Esc to interrupt");
    expect(untimed).not.toMatch(/\b\d+s\b/);

    // Connecting and non-finite anchors also omit elapsed.
    colorBar.update({ status: "connecting", interruptible: false }, enCopy);
    expect(stripTerminalSequences(colorBar.render(80)[0]!)).not.toMatch(/\b\d+s\b/);
    colorBar.update({ status: "running", startedAtMs: Number.NaN }, enCopy);
    expect(stripTerminalSequences(colorBar.render(80)[0]!)).not.toMatch(/\b\d+s\b/);

    // Live ticking across 0s -> 12s -> 1m5s -> 1h1m5s right-anchored next to localized interrupt hint.
    colorBar.update({ status: "running", startedAtMs: t0 }, enCopy);
    const enRawAt0 = colorBar.render(80)[0]!;
    expect(enRawAt0).toContain("\x1b[2m0s\x1b[0m");
    expect(visibleWidth(enRawAt0)).toBe(80);
    expect(stripTerminalSequences(enRawAt0)).toMatch(/Running\.\.\. {2,}0s {2}Esc to interrupt$/);

    vi.advanceTimersByTime(12_400);
    expect(renders).toBeGreaterThan(0);
    const enAt12s = stripTerminalSequences(colorBar.render(80)[0]!);
    expect(visibleWidth(enAt12s)).toBe(80);
    expect(enAt12s).toMatch(/Running\.\.\. {2,}12s {2}Esc to interrupt$/);
    expect(enAt12s).not.toContain("·");

    vi.advanceTimersByTime(53_000); // 65.4s -> 1m5s
    expect(stripTerminalSequences(colorBar.render(80)[0]!)).toMatch(
      /Running\.\.\. {2,}1m5s {2}Esc to interrupt$/,
    );

    vi.advanceTimersByTime(3_600_000); // 1h1m5s
    expect(stripTerminalSequences(colorBar.render(80)[0]!)).toMatch(
      /Running\.\.\. {2,}1h1m5s {2}Esc to interrupt$/,
    );

    // Non-interruptible activity with timing anchor still right-anchors elapsed without Esc hint.
    colorBar.update({ status: "running", startedAtMs: t0, interruptible: false }, enCopy);
    const nonInterruptible = stripTerminalSequences(colorBar.render(80)[0]!);
    expect(visibleWidth(nonInterruptible)).toBe(80);
    expect(nonInterruptible).toMatch(/Running\.\.\. {2,}1h1m5s$/);
    expect(nonInterruptible).not.toContain("Esc");

    // Chinese locale + NO_COLOR: zero ANSI escapes, CJK-safe width budget, clean narrow drops.
    const plainBar = new ActivityBar(createScreenTheme(false), zhCopy, () => {}, 0);
    plainBar.update(
      {
        status: "running",
        detail: "目标第 2 轮 12k/50k",
        startedAtMs: Date.now() - 42_000,
      },
      zhCopy,
    );
    const zhWide = plainBar.render(80)[0]!;
    expect(ANSI_SGR_RE.test(zhWide)).toBe(false);
    expect(visibleWidth(zhWide)).toBe(80);
    expect(zhWide).toMatch(/运行中…… {2}目标第 2 轮 12k\/50k {2,}42s {2}Esc 中断$/);
    expect(zhWide).not.toContain("·");

    // Narrowing widths never overflow and drop hint/elapsed whole without cutting mid-token.
    for (const width of [60, 42, 30, 24, 20, 16, 10, 4, 1]) {
      const row = plainBar.render(width)[0]!;
      expect(ANSI_SGR_RE.test(row)).toBe(false);
      expect(visibleWidth(row)).toBeLessThanOrEqual(width);
      if (row.includes("Esc")) expect(row).toContain("Esc 中断");
      if (row.includes("42")) expect(row).toContain("42s");
    }

    // Tight EN width where hint doesn't fit still keeps whole elapsed when room remains.
    const enPlain = new ActivityBar(createScreenTheme(false), enCopy, () => {}, 0);
    enPlain.update({ status: "running", startedAtMs: Date.now() - 12_000 }, enCopy);
    const tight20 = enPlain.render(20)[0]!;
    expect(visibleWidth(tight20)).toBeLessThanOrEqual(20);
    expect(tight20).toContain("12s");
    expect(tight20).not.toContain("Esc");

    // Long detail truncates cleanly while preserving elapsed + interrupt hint when room allows.
    enPlain.update(
      {
        status: "running",
        detail: "very long running goal detail that must clip before dropping hints",
        startedAtMs: Date.now() - 12_000,
      },
      enCopy,
    );
    const med48 = enPlain.render(48)[0]!;
    expect(visibleWidth(med48)).toBeLessThanOrEqual(48);
    expect(med48).toContain("…");
    expect(med48).toContain("12s");
    expect(med48).toContain("Esc to interrupt");

    colorBar.update({ status: "idle" }, enCopy);
    expect(colorBar.render(80)).toEqual([]);
    colorBar.stopTimer();
  });
});

describe("Long-turn duration separator projection and TranscriptView rendering", () => {
  it("emits subtle localized separators before final answers for long turns only, never session cumulative or pre-tool text", () => {
    const base = Date.parse("2026-12-14T08:00:00.000Z");
    const tr = new Transcript();

    // Turn 1 (45s): intermediate narration -> tool call -> thinking -> final answer.
    tr.handleMany([
      at(isoAt(base, 0), taskBegin()),
      at(isoAt(base, 0), userText("Diagnose the timeout")),
      at(isoAt(base, 1), requestBegin()),
      at(isoAt(base, 3), assistantText("Let me inspect the server logs first.")),
      at(
        isoAt(base, 4),
        toolCall({ name: "read_file", arguments: '{"file_path":"server.log"}', toolCallId: "c1" }),
      ),
      at(
        isoAt(base, 28),
        toolCallOutput({ toolCallId: "c1", output: "timeout at line 42", status: "completed" }),
      ),
      at(isoAt(base, 28), requestEnd("completed")),
      at(isoAt(base, 28), usageRecord(1000, 1000)),
      at(isoAt(base, 29), requestBegin()),
      at(isoAt(base, 40), thinkingMessage("Found the lock contention in server.log.")),
      at(isoAt(base, 45), assistantText("The timeout comes from lock contention in server.log.")),
      at(isoAt(base, 45), requestEnd("completed")),
      at(isoAt(base, 45), usageRecord(1200, 2200)),
      at(isoAt(base, 45), taskEnd()),
    ]);
    tr.endTask(45_000);

    // Turn 2 (3s): short turn — even though session cumulative elapsed is 48s, must NOT show a separator.
    tr.handleMany([
      at(isoAt(base, 100), taskBegin()),
      at(isoAt(base, 100), userText("Thanks, what file was it?")),
      at(isoAt(base, 101), requestBegin()),
      at(isoAt(base, 103), assistantText("It was server.log.")),
      at(isoAt(base, 103), requestEnd("completed")),
      at(isoAt(base, 103), usageRecord(500, 2700)),
      at(isoAt(base, 103), taskEnd()),
    ]);
    tr.endTask(3_000);

    // Turn 3 (75s): long thinking-only turn with no tools.
    tr.handleMany([
      at(isoAt(base, 200), taskBegin()),
      at(isoAt(base, 200), userText("Draft the fix plan")),
      at(isoAt(base, 201), requestBegin("high")),
      at(isoAt(base, 260), thinkingMessage("Comparing mutex strategies carefully.")),
      at(isoAt(base, 275), assistantText("Use a per-key lock queue with bounded wait.")),
      at(isoAt(base, 275), requestEnd("completed")),
      at(isoAt(base, 275), usageRecord(1500, 4200)),
      at(isoAt(base, 275), taskEnd()),
    ]);
    tr.endTask(75_000);

    const state = tr.snapshot();
    const enItems = projectTranscriptItems(
      state.entries,
      [],
      getMessages("en"),
      getTuiCopy("en"),
      tr.subagents,
    );
    const enSeparators = enItems.filter(
      (item) => item.kind === "notice" && item.id.startsWith("turn-duration-"),
    );
    expect(enSeparators).toHaveLength(2);
    expect(enSeparators.map((s) => (s.kind === "notice" ? s.text : ""))).toEqual([
      "── Worked for 45s ──",
      "── Worked for 1m15s ──",
    ]);
    expect(enSeparators.every((s) => s.kind === "notice" && s.tone === "muted")).toBe(true);

    // Ordering: intermediate narration comes BEFORE tool call and has no separator ahead of it;
    // Turn 1 separator sits immediately before Turn 1's final answer; Turn 2 has no separator.
    const findIdx = (pred: (item: (typeof enItems)[number]) => boolean) => enItems.findIndex(pred);
    const introIdx = findIdx(
      (item) => item.kind === "assistant" && item.text.includes("inspect the server logs"),
    );
    const toolIdx = findIdx((item) => item.kind === "tool");
    const sep1Idx = findIdx(
      (item) => item.kind === "notice" && item.text === "── Worked for 45s ──",
    );
    const final1Idx = findIdx(
      (item) => item.kind === "assistant" && item.text.includes("lock contention"),
    );
    const sep3Idx = findIdx(
      (item) => item.kind === "notice" && item.text === "── Worked for 1m15s ──",
    );
    const final3Idx = findIdx(
      (item) => item.kind === "assistant" && item.text.includes("per-key lock queue"),
    );
    expect(introIdx).toBeGreaterThan(0);
    expect(enItems[introIdx - 1]?.kind).toBe("user");
    expect(toolIdx).toBeGreaterThan(introIdx);
    expect(sep1Idx).toBe(final1Idx - 1);
    expect(sep3Idx).toBe(final3Idx - 1);

    // Render on TranscriptView with thinking hidden vs visible (Ctrl+T), color vs NO_COLOR, and ZH.
    const enView = new TranscriptView(null, {
      theme: createScreenTheme(false),
      copy: getScreenCopy("en"),
      toolsExpanded: false,
      thinkingVisible: false,
      toolCollapseHead: 4,
      toolCollapseTail: 4,
      maxExpandedToolLines: 400,
      maxStoredToolLines: 2000,
    });
    enView.setItems(enItems);
    const collapsedLines = enView.render(80);
    const collapsedPlain = collapsedLines.join("\n");
    expect(ANSI_SGR_RE.test(collapsedPlain)).toBe(false);
    expect(collapsedPlain).toContain("── Worked for 45s ──");
    expect(collapsedPlain).toContain("── Worked for 1m15s ──");
    expect(collapsedPlain).not.toContain("Comparing mutex strategies");
    expect(collapsedPlain).not.toContain("·");

    // When thinking is expanded, thinking renders ABOVE the duration separator and final answer BELOW.
    enView.updateRenderOptions({ thinkingVisible: true });
    const expandedPlain = enView.render(80).join("\n");
    const thinkingPos = expandedPlain.indexOf("Comparing mutex strategies");
    const sep3Pos = expandedPlain.indexOf("── Worked for 1m15s ──");
    const ans3Pos = expandedPlain.indexOf("Use a per-key lock queue");
    expect(thinkingPos).toBeGreaterThan(-1);
    expect(sep3Pos).toBeGreaterThan(thinkingPos);
    expect(ans3Pos).toBeGreaterThan(sep3Pos);

    // Chinese copy renders cleanly in narrow widths with zero overflow.
    const zhItems = projectTranscriptItems(
      state.entries,
      [],
      getMessages("zh"),
      getTuiCopy("zh"),
      tr.subagents,
    );
    const zhView = new TranscriptView(null, {
      theme: createScreenTheme(true),
      copy: getScreenCopy("zh"),
      toolsExpanded: false,
      thinkingVisible: false,
      toolCollapseHead: 4,
      toolCollapseTail: 4,
      maxExpandedToolLines: 400,
      maxStoredToolLines: 2000,
    });
    zhView.setItems(zhItems);
    const zhNarrow = zhView.render(24);
    for (const line of zhNarrow) expect(visibleWidth(line)).toBeLessThanOrEqual(24);
    const zhPlain = stripTerminalSequences(zhNarrow.join("\n"));
    expect(zhPlain).toContain("── 耗时 45s ──");
    expect(zhPlain).toContain("── 耗时 1m15s ──");
  });

  it("never fabricates durations for aborted, errored, cut-off, unclosed, or untimed turns", () => {
    const base = Date.parse("2026-12-14T09:00:00.000Z");
    const t = getMessages("en");
    const copy = getTuiCopy("en");

    // 1. Intermediate narration -> long tool call -> user abort: no final answer separator.
    const aborted = new Transcript();
    aborted.handleMany([
      at(isoAt(base, 0), taskBegin()),
      at(isoAt(base, 0), userText("Run full suite")),
      at(isoAt(base, 2), assistantText("Running tests now.")),
      at(
        isoAt(base, 3),
        toolCall({ name: "exec_command", arguments: '{"cmd":"pnpm test"}', toolCallId: "ab1" }),
      ),
      at(isoAt(base, 35), abortEvent("user_abort")),
      at(isoAt(base, 35), taskEnd()),
    ]);
    aborted.endTask(35_000);
    expect(
      projectTranscriptItems(aborted.entries, [], t, copy).some(
        (i) => i.kind === "notice" && i.id.startsWith("turn-duration-"),
      ),
    ).toBe(false);

    // 2. Aborted mid-stream assistant text -> no separator.
    const midStreamAbort = new Transcript();
    midStreamAbort.handleMany([
      at(isoAt(base, 0), taskBegin()),
      at(isoAt(base, 0), userText("Write essay")),
      at(isoAt(base, 25), partialText("start", "Half written")),
      at(isoAt(base, 30), abortEvent("user_abort")),
      at(isoAt(base, 30), taskEnd()),
    ]);
    midStreamAbort.endTask(30_000);
    expect(
      projectTranscriptItems(midStreamAbort.entries, [], t, copy).some(
        (i) => i.kind === "notice" && i.id.startsWith("turn-duration-"),
      ),
    ).toBe(false);

    // 3. Fatal LLM error and exhausted retries -> no separator.
    const fatal = new Transcript();
    fatal.handleMany([
      at(isoAt(base, 0), taskBegin()),
      at(isoAt(base, 0), userText("Query")),
      at(isoAt(base, 20), assistantText("Trying...")),
      at(isoAt(base, 25), requestEnd("fatal", { errorCode: "auth", errorMessage: "invalid key" })),
      at(isoAt(base, 25), taskEnd()),
    ]);
    fatal.endTask(25_000);
    expect(
      projectTranscriptItems(fatal.entries, [], t, copy).some(
        (i) => i.kind === "notice" && i.id.startsWith("turn-duration-"),
      ),
    ).toBe(false);

    const exhausted = new Transcript();
    exhausted.handleMany([
      at(isoAt(base, 0), taskBegin()),
      at(isoAt(base, 0), userText("Retry query")),
      at(isoAt(base, 15), assistantText("Earlier text")),
      at(isoAt(base, 30), requestEnd("retryable", { attempt: 3, errorCode: "timeout" })),
      at(isoAt(base, 30), taskEnd()),
    ]);
    exhausted.endTask(30_000);
    expect(
      projectTranscriptItems(exhausted.entries, [], t, copy).some(
        (i) => i.kind === "notice" && i.id.startsWith("turn-duration-"),
      ),
    ).toBe(false);

    // 4. Cut-off explicit turn (streaming without task_end) -> no separator on endTask.
    const cutOff = new Transcript();
    cutOff.handleMany([
      at(isoAt(base, 0), taskBegin()),
      at(isoAt(base, 0), userText("Stream")),
      at(isoAt(base, 20), partialText("start", "Incomplete output")),
    ]);
    cutOff.endTask(20_000);
    expect(
      projectTranscriptItems(cutOff.entries, [], t, copy).some(
        (i) => i.kind === "notice" && i.id.startsWith("turn-duration-"),
      ),
    ).toBe(false);

    // 4b. Explicit task_begin without task_end in live mode (assistantText OR partialText stop)
    // must match loadHistory: live idle + endTask reset instead of fabricating a 20s duration.
    const unclosedLiveRecords: AmspRecord[] = [
      at(isoAt(base, 0), taskBegin()),
      at(isoAt(base, 0), userText("Before live crash")),
      at(isoAt(base, 20), assistantText("Wrote text before task crashed")),
    ];
    const unclosedLiveIdle = new Transcript();
    unclosedLiveIdle.onTaskState({ type: "task_state", state: "running" });
    unclosedLiveIdle.handleMany(unclosedLiveRecords);
    unclosedLiveIdle.onTaskState({ type: "task_state", state: "idle" });
    unclosedLiveIdle.endTask(20_000);
    expect(unclosedLiveIdle.activeTurnStartedAtMs).toBeNull();
    expect(
      projectTranscriptItems(unclosedLiveIdle.entries, [], t, copy).some(
        (i) => i.kind === "notice" && i.id.startsWith("turn-duration-"),
      ),
    ).toBe(false);

    const unclosedLiveEndOnly = new Transcript();
    unclosedLiveEndOnly.onTaskState({ type: "task_state", state: "running" });
    unclosedLiveEndOnly.handleMany(unclosedLiveRecords);
    unclosedLiveEndOnly.endTask(20_000);
    expect(
      projectTranscriptItems(unclosedLiveEndOnly.entries, [], t, copy).some(
        (i) => i.kind === "notice" && i.id.startsWith("turn-duration-"),
      ),
    ).toBe(false);

    const unclosedPartialStop = new Transcript();
    unclosedPartialStop.onTaskState({ type: "task_state", state: "running" });
    unclosedPartialStop.handleMany([
      at(isoAt(base, 0), taskBegin()),
      at(isoAt(base, 0), userText("Stream cut off after stop")),
      at(isoAt(base, 20), partialText("start", "Stopped stream without task_end")),
      at(isoAt(base, 20), partialText("stop")),
    ]);
    unclosedPartialStop.onTaskState({ type: "task_state", state: "idle" });
    unclosedPartialStop.endTask(20_000);
    expect(
      projectTranscriptItems(unclosedPartialStop.entries, [], t, copy).some(
        (i) => i.kind === "notice" && i.id.startsWith("turn-duration-"),
      ),
    ).toBe(false);

    const unclosedPartialStopEndOnly = new Transcript();
    unclosedPartialStopEndOnly.onTaskState({ type: "task_state", state: "running" });
    unclosedPartialStopEndOnly.handleMany([
      at(isoAt(base, 0), taskBegin()),
      at(isoAt(base, 0), userText("Stream cut off after stop (endTask only)")),
      at(isoAt(base, 20), partialText("start", "Stopped stream without task_end")),
      at(isoAt(base, 20), partialText("stop")),
    ]);
    unclosedPartialStopEndOnly.endTask(20_000);
    expect(
      projectTranscriptItems(unclosedPartialStopEndOnly.entries, [], t, copy).some(
        (i) => i.kind === "notice" && i.id.startsWith("turn-duration-"),
      ),
    ).toBe(false);

    // 4c. requestEnd("aborted") followed by taskEnd() without an independent abort event must
    // never mark a preceding assistant text as a successful final answer (live or replay).
    const abortedWithoutEventRecords: AmspRecord[] = [
      at(isoAt(base, 0), taskBegin()),
      at(isoAt(base, 0), userText("Abort on request_end only")),
      at(isoAt(base, 1), requestBegin()),
      at(isoAt(base, 12), assistantText("First request text")),
      at(isoAt(base, 12), requestEnd("completed")),
      at(isoAt(base, 13), requestBegin()),
      at(isoAt(base, 25), requestEnd("aborted")),
      at(isoAt(base, 25), taskEnd()),
    ];
    const abortedLive = new Transcript();
    abortedLive.onTaskState({ type: "task_state", state: "running" });
    abortedLive.handleMany(abortedWithoutEventRecords);
    abortedLive.onTaskState({ type: "task_state", state: "idle" });
    abortedLive.endTask(25_000);
    expect(
      projectTranscriptItems(abortedLive.entries, [], t, copy).some(
        (i) => i.kind === "notice" && i.id.startsWith("turn-duration-"),
      ),
    ).toBe(false);

    const abortedReplay = new Transcript();
    abortedReplay.loadHistory(abortedWithoutEventRecords);
    expect(
      projectTranscriptItems(abortedReplay.entries, [], t, copy).some(
        (i) => i.kind === "notice" && i.id.startsWith("turn-duration-"),
      ),
    ).toBe(false);

    const abortedSingleRequest = new Transcript();
    abortedSingleRequest.handleMany([
      at(isoAt(base, 0), taskBegin()),
      at(isoAt(base, 0), userText("Single request aborted")),
      at(isoAt(base, 1), requestBegin()),
      at(isoAt(base, 20), assistantText("Partial persisted text")),
      at(isoAt(base, 22), requestEnd("aborted")),
      at(isoAt(base, 22), taskEnd()),
    ]);
    abortedSingleRequest.endTask(22_000);
    expect(
      projectTranscriptItems(abortedSingleRequest.entries, [], t, copy).some(
        (i) => i.kind === "notice" && i.id.startsWith("turn-duration-"),
      ),
    ).toBe(false);

    // 5. Unclosed task_begin in idle history -> no separator, no stale active anchor.
    const crashedHistory = new Transcript();
    crashedHistory.loadHistory([
      at(isoAt(base, 0), taskBegin()),
      at(isoAt(base, 0), userText("Before crash")),
      at(isoAt(base, 25), assistantText("Wrote text before hook threw")),
    ]);
    expect(crashedHistory.activeTurnStartedAtMs).toBeNull();
    expect(
      projectTranscriptItems(crashedHistory.entries, [], t, copy).some(
        (i) => i.kind === "notice" && i.id.startsWith("turn-duration-"),
      ),
    ).toBe(false);

    // 6. Records with invalid/missing timestamps -> no fake active elapsed and no separator.
    const untimed = new Transcript();
    untimed.onTaskState({ type: "task_state", state: "running" });
    untimed.handleMany([
      at("", taskBegin()),
      at("not-a-timestamp", userText("Hello")),
      at("", assistantText("World")),
    ]);
    expect(untimed.activeTurnStartedAtMs).toBeNull();
    expect(projectActivity(untimed.snapshot(), copy).startedAtMs).toBeUndefined();
    untimed.handle(at("", taskEnd()));
    untimed.endTask(25_000);
    expect(
      projectTranscriptItems(untimed.entries, [], t, copy).some(
        (i) => i.kind === "notice" && i.id.startsWith("turn-duration-"),
      ),
    ).toBe(false);

    // 7. Turn with no assistant text and turn following an unclosed task_begin:
    // the crashed unclosed turn and empty turn get zero separators, while the next valid turn settles cleanly.
    const recovery = new Transcript();
    recovery.loadHistory([
      at(isoAt(base, 0), taskBegin()),
      at(isoAt(base, 0), userText("Crashed turn")),
      at(isoAt(base, 25), assistantText("Crashed before task_end")),
      at(isoAt(base, 40), taskBegin()),
      at(isoAt(base, 40), userText("Empty turn")),
      at(isoAt(base, 60), taskEnd()),
      at("", taskBegin()),
      at(isoAt(base, 100), userText("Recovered long turn")),
      at(isoAt(base, 3765), assistantText("Completed after over an hour.")),
      at(isoAt(base, 3765), taskEnd()),
    ]);
    const recoveredSeps = projectTranscriptItems(recovery.entries, [], t, copy)
      .filter((i) => i.kind === "notice" && i.id.startsWith("turn-duration-"))
      .map((i) => (i.kind === "notice" ? i.text : ""));
    expect(recoveredSeps).toEqual(["── Worked for 1h1m5s ──"]);
  });
});

describe("Replay, reattach, clock skew, legacy traces, goals, and compaction", () => {
  it("back-dates active elapsed from server span under clock skew without duplicating separators across replay or reattach", () => {
    vi.useFakeTimers();
    // Simulate 5-hour client/server clock skew: server records are at 05:00Z, local clock is 10:00Z.
    const serverBase = Date.parse("2026-12-14T05:00:00.000Z");
    const localJoin = Date.parse("2026-12-14T10:00:00.000Z");
    vi.setSystemTime(localJoin);

    const t = getMessages("en");
    const copy = getTuiCopy("en");
    const tr = new Transcript();

    const priorTurn: AmspRecord[] = [
      at(isoAt(serverBase, 0), taskBegin()),
      at(isoAt(serverBase, 0), userText("Prior long turn")),
      at(isoAt(serverBase, 18), assistantText("Prior answer")),
      at(isoAt(serverBase, 18), requestEnd("completed")),
      at(isoAt(serverBase, 18), taskEnd()),
    ];

    // Replaying idle history twice never duplicates separators.
    tr.loadHistory(priorTurn);
    tr.loadHistory(priorTurn);
    expect(
      projectTranscriptItems(tr.entries, [], t, copy).filter(
        (i) => i.kind === "notice" && i.text === "── Worked for 18s ──",
      ),
    ).toHaveLength(1);
    expect(tr.activeTurnStartedAtMs).toBeNull();

    // Now reattach to an already-running Turn 2 whose server records span 30s (including subagent).
    tr.onTaskState({ type: "task_state", state: "running" });
    tr.handleMany([
      at(isoAt(serverBase, 100), taskBegin()),
      at(isoAt(serverBase, 100), userText("Run subagent check")),
      at(
        isoAt(serverBase, 105),
        toolCall({ name: "run_subagent", arguments: '{"prompt":"check"}', toolCallId: "sub1" }),
      ),
      withOrigin(at(isoAt(serverBase, 130), assistantText("Subagent done")), "child-1"),
    ]);

    const activityOnJoin = projectActivity(tr.snapshot(), copy);
    expect(activityOnJoin.startedAtMs).toBe(localJoin - 30_000);
    const bar = new ActivityBar(createScreenTheme(false), getScreenCopy("en"), () => {}, 0);
    bar.update(activityOnJoin, getScreenCopy("en"));
    expect(bar.render(80)[0]).toContain("30s");

    // Local clock ticks 4s forward -> elapsed shows 34s (immune to the 5h clock skew!).
    vi.advanceTimersByTime(4_000);
    expect(bar.render(80)[0]).toContain("34s");

    // Turn 2 finishes at server +36s -> task_end + task_state:idle + endTask settles ONCE.
    tr.handleMany([
      at(
        isoAt(serverBase, 132),
        toolCallOutput({ toolCallId: "sub1", output: "ok", status: "completed" }),
      ),
      at(isoAt(serverBase, 136), partialText("start", "Resumed ")),
      at(isoAt(serverBase, 136), partialText("delta", "answer.")),
      at(isoAt(serverBase, 136), partialText("stop")),
      at(isoAt(serverBase, 136), assistantText("Resumed answer.")),
      at(isoAt(serverBase, 136), requestEnd("completed")),
      at(isoAt(serverBase, 136), taskEnd()),
    ]);
    tr.onTaskState({ type: "task_state", state: "idle" });
    tr.endTask(6_000); // watchTask only saw 6s locally, but server facts say 36s!

    const afterItems = projectTranscriptItems(tr.entries, [], t, copy, tr.subagents);
    const sepTexts = afterItems
      .filter((i) => i.kind === "notice" && i.id.startsWith("turn-duration-"))
      .map((i) => (i.kind === "notice" ? i.text : ""));
    expect(sepTexts).toEqual(["── Worked for 18s ──", "── Worked for 36s ──"]);
  });

  it("handles legacy traces without task_begin/task_end, --tail cutoffs, steering/background notices, and activeRun reattach", () => {
    vi.useFakeTimers();
    const serverBase = Date.parse("2026-12-14T06:00:00.000Z");
    const localNow = Date.parse("2026-12-14T11:00:00.000Z");
    vi.setSystemTime(localNow);

    const t = getMessages("en");
    const copy = getTuiCopy("en");
    const tr = new Transcript();

    // Legacy trace: no task_begin/task_end; Turn 1 (22s) with mid-turn steering & background notice,
    // followed by short Turn 2 (4s) and image-prompted Turn 3 (15s).
    const legacyRecords: AmspRecord[] = [
      at(isoAt(serverBase, 0), userText("Legacy turn 1")),
      at(isoAt(serverBase, 5), userText(userSteeringText("Keep it brief"))),
      at(
        isoAt(serverBase, 10),
        userText(
          buildBackgroundTaskDoneMessage(
            {
              kind: "command",
              id: "bg-1",
              status: "completed",
              detail: "exit 0",
              delivery: "steering",
            },
            "Background worker finished.",
          ),
        ),
      ),
      at(isoAt(serverBase, 22), assistantText("Legacy answer 1")),
      at(isoAt(serverBase, 22), requestEnd("completed")),
      at(isoAt(serverBase, 60), userText("Legacy turn 2")),
      at(isoAt(serverBase, 64), assistantText("Legacy answer 2")),
      at(isoAt(serverBase, 64), requestEnd("completed")),
      at(isoAt(serverBase, 120), imageUrlMessage("https://example.test/diagram.png")),
      at(isoAt(serverBase, 135), assistantText("Described the diagram.")),
      at(isoAt(serverBase, 135), requestEnd("completed")),
    ];

    tr.loadHistory(legacyRecords);
    const items = projectTranscriptItems(tr.entries, [], t, copy);
    const seps = items
      .filter((i) => i.kind === "notice" && i.id.startsWith("turn-duration-"))
      .map((i) => (i.kind === "notice" ? i.text : ""));
    expect(seps).toEqual(["── Worked for 22s ──", "── Worked for 15s ──"]);

    // --tail cutoff hides Turn 1's user_text but preserves Turn 1's server start for its visible answer.
    tr.loadHistory(legacyRecords.slice(0, 5), { tail: 2 });
    const tailedSeps = projectTranscriptItems(tr.entries, [], t, copy)
      .filter((i) => i.kind === "notice" && i.id.startsWith("turn-duration-"))
      .map((i) => (i.kind === "notice" ? i.text : ""));
    expect(tailedSeps).toEqual(["── Worked for 22s ──"]);

    // Legacy mid-run reattach (`activeRun: true`) leaves the last turn open with back-dated anchor.
    tr.loadHistory(
      [
        at(isoAt(serverBase, 0), userText("Running legacy turn")),
        at(
          isoAt(serverBase, 19),
          toolCall({ name: "read_file", arguments: '{"file_path":"a.ts"}', toolCallId: "lt1" }),
        ),
      ],
      { activeRun: true },
    );
    tr.onTaskState({ type: "task_state", state: "running" });
    expect(tr.activeTurnStartedAtMs).toBe(localNow - 19_000);
    tr.handle(at(isoAt(serverBase, 24), assistantText("Finished legacy turn")));
    tr.handle(at(isoAt(serverBase, 24), requestEnd("completed")));
    tr.onTaskState({ type: "task_state", state: "idle" });
    expect(
      projectTranscriptItems(tr.entries, [], t, copy).filter(
        (i) => i.kind === "notice" && i.text === "── Worked for 24s ──",
      ),
    ).toHaveLength(1);

    // Mid-stream join where task_begin/user_text were omitted opens timing on the first active record.
    const midJoin = new Transcript();
    midJoin.onTaskState({ type: "task_state", state: "running" });
    midJoin.handleMany([
      at(
        isoAt(serverBase, 200),
        toolCall({ name: "read_file", arguments: '{"file_path":"b.ts"}', toolCallId: "mj1" }),
      ),
      at(
        isoAt(serverBase, 216),
        toolCallOutput({ toolCallId: "mj1", output: "ok", status: "completed" }),
      ),
    ]);
    expect(midJoin.activeTurnStartedAtMs).toBe(localNow - 16_000);
    midJoin.handle(at(isoAt(serverBase, 221), assistantText("Mid-join answer")));
    midJoin.handle(at(isoAt(serverBase, 221), taskEnd()));
    midJoin.onTaskState({ type: "task_state", state: "idle" });
    expect(
      projectTranscriptItems(midJoin.entries, [], t, copy).filter(
        (i) => i.kind === "notice" && i.text === "── Worked for 21s ──",
      ),
    ).toHaveLength(1);
  });

  it("resets per-round elapsed on goals, preserves turn timing across mid-turn compaction, and never adds a divider for manual compaction", () => {
    vi.useFakeTimers();
    const base = Date.parse("2026-12-14T07:00:00.000Z");
    const localStart = Date.parse("2026-12-14T12:00:00.000Z");
    vi.setSystemTime(localStart);

    const t = getMessages("en");
    const copy = getTuiCopy("en");
    const tr = new Transcript();

    // 1. Manual compaction outside a task: drives compacting elapsed, emits zero final-answer separator.
    tr.onTaskState({ type: "task_state", state: "compacting" });
    tr.handle(
      at(
        isoAt(base, 0),
        compactionBegin({ reason: "manual", mode: "summarize", context: 50_000, turns: 10 }),
      ),
    );
    expect(projectActivity(tr.snapshot(), copy)).toEqual({
      status: "compacting",
      interruptible: true,
      startedAtMs: localStart,
    });
    vi.advanceTimersByTime(14_000);
    tr.handle(
      at(
        isoAt(base, 14),
        compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }),
      ),
    );
    tr.onTaskState({ type: "task_state", state: "idle" });
    tr.endCompact(14_000);
    expect(tr.activeTurnStartedAtMs).toBeNull();
    expect(
      projectTranscriptItems(tr.entries, [], t, copy).some(
        (i) => i.kind === "notice" && i.id.startsWith("turn-duration-"),
      ),
    ).toBe(false);

    // 2. Mid-turn compaction + context rotation keeps one continuous turn duration.
    tr.onTaskState({ type: "task_state", state: "running" });
    tr.handleMany([
      at(isoAt(base, 20), taskBegin()),
      at(isoAt(base, 20), userText("Refactor module")),
      at(
        isoAt(base, 25),
        compactionBegin({ reason: "context", mode: "summarize", context: 90_000, turns: 20 }),
      ),
      at(
        isoAt(base, 32),
        compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
      ),
      at(
        isoAt(base, 32),
        sessionMeta({
          session_id: SESSION_ID,
          provider: "anthropic",
          model_id: "claude-opus-4",
          model_context_window: 200_000,
          system_prompt: "sys",
          agent_state: "/tmp/a",
          workspace: "/tmp/w",
          source: "user",
        }),
      ),
      at(isoAt(base, 33), userText(buildContextSummaryText("summary"))),
      at(isoAt(base, 40), assistantText("Refactored cleanly.")),
      at(isoAt(base, 40), requestEnd("completed")),
      at(isoAt(base, 40), taskEnd()),
    ]);
    tr.onTaskState({ type: "task_state", state: "idle" });
    expect(
      projectTranscriptItems(tr.entries, [], t, copy).filter(
        (i) => i.kind === "notice" && i.text === "── Worked for 20s ──",
      ),
    ).toHaveLength(1);

    // 3. Goal rounds reset per-round elapsed without going idle between rounds.
    const round1Local = Date.now();
    tr.onTaskState({ type: "task_state", state: "running" });
    tr.onGoalEvent({
      type: "goal_started",
      sessionId: SESSION_ID,
      objective: "ship",
      budget: 50_000,
    });
    tr.onGoalEvent({
      type: "goal_round",
      sessionId: SESSION_ID,
      round: 1,
      used: 1000,
      budget: 50_000,
    });
    tr.handleMany([
      at(isoAt(base, 100), taskBegin()),
      at(isoAt(base, 100), userText("goal round 1", "harness")),
      at(isoAt(base, 115), assistantText("Round 1 output")),
      at(isoAt(base, 115), requestEnd("completed")),
      at(
        isoAt(base, 115),
        hookEvent({
          hook: "stop",
          name: "goal",
          decision: "continue",
          output: { status: "active", round: 1, tokens_used: 1000, budget: 50_000 },
        }),
      ),
      at(isoAt(base, 115), taskEnd()),
    ]);

    vi.advanceTimersByTime(15_000);
    const round2Local = Date.now();
    expect(round2Local).toBe(round1Local + 15_000);
    tr.onGoalEvent({
      type: "goal_round",
      sessionId: SESSION_ID,
      round: 2,
      used: 2500,
      budget: 50_000,
    });
    tr.handleMany([
      at(isoAt(base, 116), taskBegin()),
      at(isoAt(base, 116), userText("goal round 2", "harness")),
    ]);

    const round2Activity = projectActivity(tr.snapshot(), copy);
    expect(round2Activity.detail).toContain("goal round 2");
    expect(round2Activity.startedAtMs).toBe(round2Local);
  });

  it("excludes failed/fatal and unclosed compactions from settling a preceding answer while preserving success and subsequent recovery", () => {
    const base = Date.parse("2026-12-14T07:30:00.000Z");
    const t = getMessages("en");
    const copy = getTuiCopy("en");
    const durationSeps = (tr: Transcript) =>
      projectTranscriptItems(tr.entries, [], t, copy).filter(
        (i) => i.kind === "notice" && i.id.startsWith("turn-duration-"),
      );

    // 1. P1 regression: assistant@20 -> compaction_begin@21 -> compaction_end(fatal)@22 -> task_end@23
    // must never stamp assistant@20 (with or without request_end, live or replay).
    const fatalRecords: AmspRecord[] = [
      at(isoAt(base, 0), taskBegin()),
      at(isoAt(base, 0), userText("Compact after answer")),
      at(isoAt(base, 1), requestBegin()),
      at(isoAt(base, 20), assistantText("Preceding answer before fatal compaction")),
      at(isoAt(base, 20), requestEnd("completed")),
      at(
        isoAt(base, 21),
        compactionBegin({ reason: "context", mode: "summarize", context: 150_000, turns: 30 }),
      ),
      at(
        isoAt(base, 22),
        compactionEnd({
          reason: "context",
          mode: "summarize",
          status: "fatal",
          errorCode: "rejected",
          errorMessage: "compaction failed",
        }),
      ),
      at(isoAt(base, 23), taskEnd()),
    ];
    const fatalLive = new Transcript();
    fatalLive.onTaskState({ type: "task_state", state: "running" });
    fatalLive.handleMany(fatalRecords);
    fatalLive.onTaskState({ type: "task_state", state: "idle" });
    fatalLive.endTask(23_000);
    expect(durationSeps(fatalLive)).toEqual([]);

    const fatalReplay = new Transcript();
    fatalReplay.loadHistory(fatalRecords);
    expect(durationSeps(fatalReplay)).toEqual([]);

    // Non-completed compaction statuses (fatal without request_end, aborted, retryable) also exclude preceding answer.
    for (const status of ["fatal", "aborted", "retryable"] as const) {
      const tr = new Transcript();
      tr.loadHistory([
        at(isoAt(base, 0), taskBegin()),
        at(isoAt(base, 0), userText(`Compaction ${status}`)),
        at(isoAt(base, 20), assistantText("Preceding answer")),
        at(
          isoAt(base, 21),
          compactionBegin({ reason: "context", mode: "summarize", context: 150_000, turns: 30 }),
        ),
        at(isoAt(base, 22), compactionEnd({ reason: "context", mode: "summarize", status })),
        at(isoAt(base, 23), taskEnd()),
      ]);
      expect(durationSeps(tr)).toEqual([]);
    }

    // 2. Unclosed compaction excludes preceding answer (explicit & legacy) without blocking subsequent turns.
    const unclosedRecords: AmspRecord[] = [
      at(isoAt(base, 0), taskBegin()),
      at(isoAt(base, 0), userText("Unclosed compaction turn")),
      at(isoAt(base, 1), requestBegin()),
      at(isoAt(base, 20), assistantText("Answer before unclosed compaction")),
      at(isoAt(base, 20), requestEnd("completed")),
      at(
        isoAt(base, 21),
        compactionBegin({ reason: "context", mode: "summarize", context: 150_000, turns: 30 }),
      ),
      at(isoAt(base, 23), taskEnd()),
      at(isoAt(base, 30), taskBegin()),
      at(isoAt(base, 30), userText("Next clean turn")),
      at(isoAt(base, 50), assistantText("Clean turn answer")),
      at(isoAt(base, 50), requestEnd("completed")),
      at(isoAt(base, 50), taskEnd()),
    ];
    const unclosedReplay = new Transcript();
    unclosedReplay.loadHistory(unclosedRecords);
    const unclosedItems = projectTranscriptItems(unclosedReplay.entries, [], t, copy);
    const unclosedSeps = unclosedItems.filter(
      (i) => i.kind === "notice" && i.id.startsWith("turn-duration-"),
    );
    expect(unclosedSeps.map((i) => (i.kind === "notice" ? i.text : ""))).toEqual([
      "── Worked for 20s ──",
    ]);
    const cleanSepIdx = unclosedItems.findIndex(
      (i) => i.kind === "notice" && i.id.startsWith("turn-duration-"),
    );
    expect(unclosedItems[cleanSepIdx + 1]).toMatchObject({
      kind: "assistant",
      text: "Clean turn answer",
    });

    const unclosedLegacy = new Transcript();
    unclosedLegacy.loadHistory([
      at(isoAt(base, 0), userText("Legacy unclosed compaction")),
      at(isoAt(base, 20), assistantText("Legacy answer")),
      at(
        isoAt(base, 21),
        compactionBegin({ reason: "context", mode: "summarize", context: 150_000, turns: 30 }),
      ),
    ]);
    expect(durationSeps(unclosedLegacy)).toEqual([]);

    // 3. Successful post-answer compaction preserves settling the preceding answer.
    const postSuccess = new Transcript();
    postSuccess.loadHistory([
      at(isoAt(base, 0), taskBegin()),
      at(isoAt(base, 0), userText("Post-answer compaction")),
      at(isoAt(base, 1), requestBegin()),
      at(isoAt(base, 20), assistantText("Completed answer before successful compaction")),
      at(isoAt(base, 20), requestEnd("completed")),
      at(
        isoAt(base, 21),
        compactionBegin({ reason: "context", mode: "summarize", context: 150_000, turns: 30 }),
      ),
      at(
        isoAt(base, 22),
        compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
      ),
      at(isoAt(base, 23), taskEnd()),
    ]);
    expect(durationSeps(postSuccess).map((i) => (i.kind === "notice" ? i.text : ""))).toEqual([
      "── Worked for 20s ──",
    ]);

    // 4. Subsequent actual recovery after failed compaction settles the recovered answer (never the preceding one),
    // while an empty follow-up request or compaction without a new answer never retroactively stamps the preceding one.
    const recovered = new Transcript();
    recovered.loadHistory([
      at(isoAt(base, 0), taskBegin()),
      at(isoAt(base, 0), userText("Recover after failed compaction")),
      at(isoAt(base, 1), requestBegin()),
      at(isoAt(base, 20), assistantText("Earlier text before failed compaction")),
      at(isoAt(base, 20), requestEnd("completed")),
      at(
        isoAt(base, 21),
        compactionBegin({ reason: "context", mode: "summarize", context: 150_000, turns: 30 }),
      ),
      at(isoAt(base, 22), compactionEnd({ reason: "context", mode: "summarize", status: "fatal" })),
      at(isoAt(base, 23), requestBegin()),
      at(isoAt(base, 30), assistantText("Actual recovered final answer")),
      at(isoAt(base, 30), requestEnd("completed")),
      at(isoAt(base, 30), taskEnd()),
    ]);
    const recoveredItems = projectTranscriptItems(recovered.entries, [], t, copy);
    const recoveredSeps = recoveredItems.filter(
      (i) => i.kind === "notice" && i.id.startsWith("turn-duration-"),
    );
    expect(recoveredSeps.map((i) => (i.kind === "notice" ? i.text : ""))).toEqual([
      "── Worked for 30s ──",
    ]);
    const recoveredSepIdx = recoveredItems.findIndex(
      (i) => i.kind === "notice" && i.id.startsWith("turn-duration-"),
    );
    expect(recoveredItems[recoveredSepIdx + 1]).toMatchObject({
      kind: "assistant",
      text: "Actual recovered final answer",
    });

    const noNewAnswer = new Transcript();
    noNewAnswer.loadHistory([
      at(isoAt(base, 0), taskBegin()),
      at(isoAt(base, 0), userText("Failed compaction then empty recovery")),
      at(isoAt(base, 1), requestBegin()),
      at(isoAt(base, 20), assistantText("Earlier text")),
      at(isoAt(base, 20), requestEnd("completed")),
      at(
        isoAt(base, 21),
        compactionBegin({ reason: "context", mode: "summarize", context: 150_000, turns: 30 }),
      ),
      at(isoAt(base, 22), compactionEnd({ reason: "context", mode: "summarize", status: "fatal" })),
      at(isoAt(base, 23), requestBegin()),
      at(isoAt(base, 25), requestEnd("completed")),
      at(isoAt(base, 26), taskEnd()),
    ]);
    expect(durationSeps(noNewAnswer)).toEqual([]);
  });

  it("ticks active elapsed live through createTuiScreen under NO_COLOR=1 and clears on idle", async () => {
    vi.useFakeTimers();
    const start = Date.parse("2026-12-14T12:00:00.000Z");
    vi.setSystemTime(start);

    const term = new FakeTerminal(80, 24);
    const screen = createTuiScreen({
      terminal: term,
      locale: "en",
      env: { NO_COLOR: "1" },
      spinnerIntervalMs: 100,
      processHooks: false,
      initialState: {
        activity: { status: "running", startedAtMs: start },
      },
    });
    try {
      screen.start();
      const atStart = screen.getRenderedLines(80).join("\n");
      expect(ANSI_SGR_RE.test(atStart)).toBe(false);
      expect(atStart).toMatch(/Running\.\.\. {2,}0s {2}Esc to interrupt/);

      vi.advanceTimersByTime(7_000);
      const at7s = screen.getRenderedLines(80).join("\n");
      expect(ANSI_SGR_RE.test(at7s)).toBe(false);
      expect(at7s).toMatch(/Running\.\.\. {2,}7s {2}Esc to interrupt/);

      screen.setActivity({ status: "idle" });
      expect(screen.getRenderedLines(80).join("\n")).not.toContain("Running...");
    } finally {
      await screen.dispose();
    }
  });
});

describe("runTui end-to-end per-turn elapsed and long-turn separators", () => {
  let server: FakeServer;
  let uninstall: () => void;

  afterEach(() => {
    uninstall?.();
  });

  it("shows live per-turn elapsed, resets on a second short turn, and renders localized separators without duplicates on --resume", async () => {
    server = new FakeServer();
    uninstall = server.install();

    const base = Date.parse("2026-12-14T04:00:00.000Z");
    let turnCount = 0;
    server.hangTasks = true;
    server.onTask = (_s, body) => {
      turnCount += 1;
      const text = (body.input as Array<{ text: string }>)[0]!.text;
      if (turnCount === 1) {
        return [
          at(isoAt(base, 0), taskBegin()),
          at(isoAt(base, 0), userText(text)),
          at(isoAt(base, 12), partialThinking("start", "Analyzing...")),
        ];
      }
      return [
        at(isoAt(base, 100), taskBegin()),
        at(isoAt(base, 100), userText(text)),
        at(isoAt(base, 100), partialText("start", "Quick ")),
      ];
    };

    const term = new FakeTerminal(100, 30);
    const done = runTui({ approvalMode: "allow-all", verbose: false }, getMessages("en"), {
      terminal: term,
      out: { write: () => true },
      color: false,
      spinnerIntervalMs: 0,
      processHooks: false,
    });

    await vi.waitFor(() => expect(term.started).toBe(true));

    // Turn 1 (long, 25s): active work line shows 12s from server records next to `Esc to interrupt`.
    term.pasteAndSubmit("Analyze build failure");
    await vi.waitFor(() => expect(server.sessions.size).toBe(1));
    const [session] = [...server.sessions.values()];
    await vi.waitFor(() =>
      expect(term.plainOutput()).toMatch(/Running\.\.\. {2,}12s {2}Esc to interrupt/),
    );

    const beforeFinish1 = term.mark();
    server.finishRun(session!.sessionId, [
      at(isoAt(base, 20), partialThinking("stop")),
      at(isoAt(base, 20), thinkingMessage("Analyzing...")),
      at(isoAt(base, 25), assistantText("Fixed the broken import in index.ts.")),
      at(isoAt(base, 25), requestEnd("completed")),
      at(isoAt(base, 25), usageRecord(1000, 1000)),
      at(isoAt(base, 25), taskEnd()),
    ]);
    await vi.waitFor(() =>
      expect(term.outputSince(beforeFinish1)).toContain("Fixed the broken import in index.ts."),
    );
    const afterTurn1 = term.outputSince(beforeFinish1);
    expect(afterTurn1).toContain("── Worked for 25s ──");
    expect(afterTurn1.indexOf("── Worked for 25s ──")).toBeLessThan(
      afterTurn1.indexOf("Fixed the broken import in index.ts."),
    );

    // Turn 2 (short, 2s): active work line resets to 0s (not 25s!), and emits no duration separator.
    const beforeTurn2 = term.mark();
    term.pasteAndSubmit("Thanks!");
    await vi.waitFor(() =>
      expect(term.outputSince(beforeTurn2)).toMatch(/Running\.\.\. {2,}0s {2}Esc to interrupt/),
    );
    server.finishRun(session!.sessionId, [
      at(isoAt(base, 102), partialText("stop")),
      at(isoAt(base, 102), assistantText("Quick reply.")),
      at(isoAt(base, 102), requestEnd("completed")),
      at(isoAt(base, 102), usageRecord(200, 1200)),
      at(isoAt(base, 102), taskEnd()),
    ]);
    await vi.waitFor(() => expect(term.outputSince(beforeTurn2)).toContain("Quick reply."));
    expect(term.outputSince(beforeTurn2)).not.toContain("Worked for");

    term.pasteAndSubmit("/exit");
    await done;

    // Now test ZH `--resume` mid-run reattach: prior 20s turn + running 32s turn -> finishes at 35s.
    server.history = [
      at(isoAt(base, 0), taskBegin()),
      at(isoAt(base, 0), userText("第一轮问题")),
      at(isoAt(base, 20), assistantText("第一轮回答")),
      at(isoAt(base, 20), requestEnd("completed")),
      at(isoAt(base, 20), taskEnd()),
    ];
    server.liveRun = [
      at(isoAt(base, 200), taskBegin()),
      at(isoAt(base, 200), userText("第二轮长任务")),
      at(
        isoAt(base, 232),
        toolCall({ name: "exec_command", arguments: '{"cmd":"pnpm test"}', toolCallId: "r1" }),
      ),
    ];
    server.addSession({ sessionId: SESSION_ID, status: "running" });

    const zhTerm = new FakeTerminal(100, 30);
    const zhDone = runTui(
      { approvalMode: "allow-all", verbose: false, resume: SESSION_ID },
      getMessages("zh"),
      {
        terminal: zhTerm,
        out: { write: () => true },
        color: false,
        spinnerIntervalMs: 0,
        processHooks: false,
      },
    );

    await vi.waitFor(() => expect(zhTerm.plainOutput()).toMatch(/运行中…… {2,}32s {2}Esc 中断/));
    expect(zhTerm.plainOutput()).toContain("── 耗时 20s ──");

    const beforeResumedDone = zhTerm.mark();
    server.finishRun(SESSION_ID, [
      at(
        isoAt(base, 233),
        toolCallOutput({ toolCallId: "r1", output: "all passed", status: "completed" }),
      ),
      at(isoAt(base, 235), assistantText("第二轮最终结论。")),
      at(isoAt(base, 235), requestEnd("completed")),
      at(isoAt(base, 235), taskEnd()),
    ]);
    await vi.waitFor(() =>
      expect(zhTerm.outputSince(beforeResumedDone)).toContain("第二轮最终结论。"),
    );

    const finalZhOutput = zhTerm.outputSince(beforeResumedDone);
    expect(finalZhOutput).toContain("── 耗时 35s ──");
    expect(countOccurrences(finalZhOutput, "── 耗时 35s ──")).toBe(1);
    expect(countOccurrences(finalZhOutput, "── 耗时 20s ──")).toBeLessThanOrEqual(1);
    expect(NON_RESET_SGR_RE.test(zhTerm.writes.join(""))).toBe(false);

    zhTerm.pasteAndSubmit("/exit");
    await zhDone;
  });
});
