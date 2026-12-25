/**
 * Live per-tool metrics wiring and authoritative exit-status integration tests.
 *
 * Scenarios:
 * - Given a live tool call streaming output then going silent, advancing the existing `ActivityBar`
 *   spinner ticks elapsed time, decays delivery rate to `0 B/s`, transitions `running` -> `quiet`,
 *   keeps sticky prompt layout versions fresh without churning settled siblings, and stops polling
 *   once settled.
 * - Given parent and nested child transcripts reusing the same `tool_call_id` and per-scope entry
 *   ids, metrics stay strictly isolated per origin while parent `run_subagent` reflects live child
 *   activity.
 * - Given spoofed `[exit code: 2]` / signal lines in stdout under structured `exit_code: 0` (or
 *   absent command metadata), `rg` exit 1 (0 matches), real non-zero exits, and signals,
 *   structured outcomes are authoritative and `rg` exit 1 is never treated as a generic failure.
 * - Given settled `read_file` and `rg` calls with metrics, headers/rows never duplicate old counts,
 *   `Ctrl+O` expands verbatim output while preserving stats, and unchanged settled tools keep cache.
 */
import { stripTerminalSequences, type Terminal } from "@earendil-works/pi-tui";
import {
  partialToolCallOutput,
  toolCall,
  toolCallOutput,
  withOrigin,
  type AmspRecord,
  type ToolOutputCommandMeta,
  type ToolStatus,
} from "@prismshadow/penguin-core";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Transcript } from "@prismshadow/penguin-cli-runtime/transcript";
import { getTuiCopy } from "../src/copy.js";
import { projectTranscriptItems } from "../src/projection.js";
import { getScreenCopy } from "../src/screen/copy.js";
import { createTuiScreen, type PenguinTuiScreen } from "../src/screen/index.js";
import { createScreenTheme, type ScreenTheme } from "../src/screen/theme.js";
import { createToolHighlightPalette } from "../src/screen/tool-highlight.js";
import { TranscriptView } from "../src/screen/transcript.js";
import type { ToolTranscriptItem } from "../src/screen/types.js";

const T0 = Date.parse("2026-01-01T00:00:00.000Z");
const at = <T extends AmspRecord>(rec: T, offsetMs: number): T => ({
  ...rec,
  timestamp: new Date(T0 + offsetMs).toISOString(),
});

const callRec = (
  toolCallId: string,
  name: string,
  args: Record<string, unknown>,
  offsetMs: number,
) => at(toolCall({ toolCallId, name, arguments: JSON.stringify(args) }), offsetMs);

const partialOut = (
  toolCallId: string,
  eventType: "start" | "delta" | "stop",
  output: string,
  offsetMs: number,
) => at(partialToolCallOutput({ toolCallId, eventType, output }), offsetMs);

const doneOut = (
  toolCallId: string,
  output: string,
  status: ToolStatus,
  offsetMs: number,
  command?: ToolOutputCommandMeta,
) =>
  at(
    toolCallOutput({ toolCallId, output, status, ...(command !== undefined ? { command } : {}) }),
    offsetMs,
  );

function createStubTerminal(columns = 90, rows = 24): Terminal & { readonly writes: string[] } {
  const writes: string[] = [];
  const noop = (): void => {};
  const keys =
    "moveBy hideCursor showCursor clearLine clearFromCursor clearScreen setTitle setProgress setProgramStatus";
  const base = Object.fromEntries(keys.split(" ").map((k) => [k, noop])) as unknown as Terminal;
  return {
    ...base,
    columns,
    rows,
    kittyProtocolActive: false,
    writes,
    write: (data: string) => {
      writes.push(data);
    },
    start: noop,
    stop: noop,
    drainInput: async () => {},
  };
}

function makeColorTheme(): ScreenTheme {
  const detected = createScreenTheme(true);
  return detected.colorEnabled ? detected : createScreenTheme(true, { colorDepth: "truecolor" });
}

function statsFail(theme: ScreenTheme): (text: string) => string {
  return theme.colorDepth === "truecolor" || theme.colorDepth === "256"
    ? createToolHighlightPalette(theme).fail
    : theme.danger;
}

function makeView(colorOrTheme: boolean | ScreenTheme = false): TranscriptView {
  const theme = typeof colorOrTheme === "boolean" ? createScreenTheme(colorOrTheme) : colorOrTheme;
  return new TranscriptView(null, {
    theme,
    copy: getScreenCopy("en"),
    toolsExpanded: false,
    thinkingVisible: false,
    toolCollapseHead: 4,
    toolCollapseTail: 4,
    maxExpandedToolLines: 400,
    maxStoredToolLines: 2000,
  });
}

const activeScreens: PenguinTuiScreen[] = [];
afterEach(async () => {
  vi.useRealTimers();
  while (activeScreens.length > 0) await activeScreens.pop()!.dispose();
});

describe("TUI live per-tool metrics wiring", () => {
  it("ticks live clock and rates via existing spinner without new output, updates sticky layout, and stops on settlement", async () => {
    vi.useFakeTimers();
    let nowMono = 1_000;
    const tr = new Transcript({ now: () => nowMono });
    const t = getMessages("en");
    const copy = getTuiCopy("en");

    // Pre-existing settled tool to verify unchanged settled items keep their cache.
    tr.handle(callRec("c-old", "exec_command", { cmd: "echo ok" }, 0));
    tr.handle(partialOut("c-old", "start", "", 10));
    tr.handle(
      doneOut("c-old", "ok\n", "completed", 60, {
        exit_code: 0,
        signal: null,
        background: false,
        raw_output_bytes: 3,
      }),
    );

    // Live running tool that emits 2 KiB then goes silent.
    nowMono = 2_000;
    tr.handle(callRec("c-live", "exec_command", { cmd: "pnpm build" }, 100));
    tr.handle(partialOut("c-live", "start", "", 100));
    tr.handle(partialOut("c-live", "delta", `${"a".repeat(2047)}\n`, 100));

    const term = createStubTerminal(90, 24);
    const screen = createTuiScreen({
      terminal: term,
      color: false,
      spinnerIntervalMs: 50,
      initialState: {
        items: projectTranscriptItems(tr.entries, [], t, copy, tr.subagents, tr),
        activity: { status: "running" },
      },
    });
    activeScreens.push(screen);
    screen.start();

    const frame0 = stripTerminalSequences(screen.getRenderedLines(90).join("\n"));
    expect(frame0).toContain("$ echo ok");
    expect(frame0).toContain("exit 0  50ms | 3 B");
    expect(frame0).toContain("$ pnpm build");
    expect(frame0).not.toContain("pnpm build  running");
    expect(frame0).toContain("running   0.0s | 2.0 KiB/s | last  0s ago");
    expect(frame0).toMatch(
      /\$ pnpm build\s{2,}running   0\.0s \| 2\.0 KiB\/s \| last  0s ago \| ctx\s+~512 tok/,
    );

    // Advance monotonic clock + spinner WITHOUT any new transcript events or screen.update().
    term.writes.length = 0;
    nowMono = 2_400;
    await vi.advanceTimersByTimeAsync(60);
    const written1 = stripTerminalSequences(term.writes.join(""));
    expect(written1).toContain("0.4s");
    const frame1 = stripTerminalSequences(screen.getRenderedLines(90).join("\n"));
    expect(frame1).toContain("running   0.4s | 2.0 KiB/s | last  0s ago");

    // Advance past 1s rate window and 5s quiet threshold with still zero new output.
    term.writes.length = 0;
    nowMono = 7_600;
    await vi.advanceTimersByTimeAsync(60);
    const written2 = stripTerminalSequences(term.writes.join(""));
    expect(written2).toContain("quiet");
    expect(written2).toContain("5.6s");
    const frame2 = stripTerminalSequences(screen.getRenderedLines(90).join("\n"));
    expect(frame2).toContain("quiet   5.6s |     0 B/s | last  5s ago");

    // Verify TranscriptView sticky layout index bumps on live ticks and preserves settled rows.
    const view = makeView(false);
    const liveItems = projectTranscriptItems(tr.entries, [], t, copy, tr.subagents, tr);
    const liveTool = liveItems[1] as ToolTranscriptItem;
    const pollSpy = vi.fn(() => liveTool.getMetrics?.());
    view.setItems([liveItems[0]!, { ...liveTool, getMetrics: pollSpy }]);

    const snapA = view.render(90);
    const layoutA = view.getStickyPromptLayout(90);
    const settledHeaderRef = snapA[0];
    nowMono = 8_200;
    const snapB = view.render(90);
    const layoutB = view.getStickyPromptLayout(90);
    expect(layoutB.version).toBeGreaterThan(layoutA.version);
    expect(snapB[0]).toBe(settledHeaderRef);
    expect(stripTerminalSequences(snapB.join("\n"))).toContain("quiet   6.2s");

    // Settle the live tool and verify polling stops completely.
    tr.handle(
      doneOut("c-live", `${"a".repeat(2047)}\n`, "completed", 6_300, {
        exit_code: 0,
        signal: null,
        background: false,
        raw_output_bytes: 2048,
      }),
    );
    const settledItems = projectTranscriptItems(tr.entries, [], t, copy, tr.subagents, tr);
    expect((settledItems[1] as ToolTranscriptItem).getMetrics).toBeUndefined();

    screen.update({ items: settledItems, activity: { status: "idle" } });
    const settledFrame = stripTerminalSequences(screen.getRenderedLines(90).join("\n"));
    expect(settledFrame).toContain("$ pnpm build");
    expect(settledFrame).toMatch(/\$ pnpm build\s{2,}exit 0  6\.2s \| 2 KiB \| ctx ~512 tok/);
    expect(settledFrame).not.toMatch(/running\s+\d|quiet\s+\d|KiB\/s|B\/s/);

    pollSpy.mockClear();
    view.setItems(settledItems);
    const frozen1 = view.render(90);
    nowMono = 15_000;
    vi.advanceTimersByTime(500);
    const frozen2 = view.render(90);
    expect(frozen2).toBe(frozen1);
    expect(pollSpy).not.toHaveBeenCalled();
  });

  it("keeps live layout stable without switching between inline and fallback across active ticks", () => {
    let nowMono = 1_000;
    const tr = new Transcript({ now: () => nowMono });
    const t = getMessages("en");
    const copy = getTuiCopy("en");

    tr.handle(callRec("c-stab", "exec_command", { cmd: "pnpm run typecheck" }, 0));
    tr.handle(partialOut("c-stab", "start", "", 0));

    const view = makeView(false);
    const syncAndRender = (width: number) => {
      view.setItems(projectTranscriptItems(tr.entries, [], t, copy, tr.subagents, tr));
      return view.render(width).map(stripTerminalSequences);
    };

    // Header `$ pnpm run typecheck` (20 cols) + gap 2 + active reserve 60 = 82 inner cols (width 86).
    // At width 84 (inner 80), active ticks stay in fallback across no-output -> streaming -> quiet -> streaming.
    const fb0 = syncAndRender(84);
    expect(fb0[0]!.trim()).toBe("$ pnpm run typecheck");
    expect(fb0[1]).toContain("running");

    nowMono = 1_400;
    tr.handle(partialOut("c-stab", "delta", `${"a".repeat(2047)}\n`, 400));
    const fb1 = syncAndRender(84);
    expect(fb1[0]!.trim()).toBe("$ pnpm run typecheck");
    expect(fb1[fb1.length - 2]).toContain("running");

    nowMono = 7_600;
    const fb2 = view.render(84).map(stripTerminalSequences);
    expect(fb2[0]!.trim()).toBe("$ pnpm run typecheck");
    expect(fb2[fb2.length - 2]).toContain("quiet");
    expect(fb2.length).toBe(fb1.length);

    // At width 86 (inner 82), active ticks stay inline on row 0 across quiet and running updates.
    const inQuiet = view.render(86).map(stripTerminalSequences);
    expect(inQuiet[0]!.trim()).toMatch(/^\$ pnpm run typecheck\s{2,}quiet\s+/);
    nowMono = 8_000;
    tr.handle(partialOut("c-stab", "delta", `${"b".repeat(2047)}\n`, 7_000));
    const inRun = syncAndRender(86);
    expect(inRun[0]!.trim()).toMatch(/^\$ pnpm run typecheck\s{2,}running\s+/);
    expect(inRun.length).toBe(inQuiet.length);
  });

  it("isolates parent and nested child tool metrics even with identical toolCallId and entry ids", () => {
    let nowMono = 500;
    const tr = new Transcript({ now: () => nowMono });
    const t = getMessages("en");
    const copy = getTuiCopy("en");

    // Parent spawns subagent (entry 1) and runs its own tool with toolCallId "shared".
    tr.handle(callRec("sub-call", "run_subagent", { task: "audit" }, 0));
    tr.handle(partialOut("sub-call", "start", "", 0));
    tr.handle(callRec("shared", "exec_command", { cmd: "echo parent" }, 10));
    tr.handle(partialOut("shared", "start", "", 10));
    tr.handle(
      doneOut("shared", "parent\n", "completed", 110, {
        exit_code: 0,
        signal: null,
        background: false,
        raw_output_bytes: 7,
      }),
    );

    // Child also has entry id 1 AND toolCallId "shared" — still running live.
    nowMono = 1_500;
    tr.handle(
      withOrigin(callRec("shared", "exec_command", { cmd: "pnpm child-test" }, 200), "child-alpha"),
    );
    tr.handle(withOrigin(partialOut("shared", "start", "", 200), "child-alpha"));
    tr.handle(
      withOrigin(partialOut("shared", "delta", `${"x".repeat(1023)}\n`, 200), "child-alpha"),
    );

    const items = projectTranscriptItems(tr.entries, [], t, copy, tr.subagents, tr);
    const toolItems = items.filter((item): item is ToolTranscriptItem => item.kind === "tool");
    const subItem = toolItems.find((i) => i.name === "run_subagent")!;
    const parentTool = toolItems.find((i) => i.origin === undefined && i.name === "exec_command")!;
    const childTool = toolItems.find((i) => i.origin !== undefined)!;

    expect(parentTool.metrics?.key).not.toBe(childTool.metrics?.key);
    expect(parentTool.metrics?.command?.exitCode).toBe(0);
    expect(parentTool.getMetrics).toBeUndefined();
    expect(childTool.metrics?.isLive).toBe(true);
    expect(childTool.getMetrics).toBeTypeOf("function");
    expect(subItem.metrics?.subagent?.activeToolCount).toBe(1);

    const view = makeView(false);
    view.setItems(items);
    nowMono = 1_800;
    const livePlain = stripTerminalSequences(view.render(100).join("\n"));
    expect(livePlain).toContain("$ echo parent");
    expect(livePlain).toContain("exit 0  100ms");
    expect(livePlain).toContain("1 active tool");
    expect(livePlain).toContain("running   0.3s | 1.0 KiB/s");

    // Settle child with exit 2; parent must remain green exit 0.
    tr.handle(
      withOrigin(
        doneOut("shared", "Error: child boom\n[exit code: 2]\n", "completed", 900, {
          exit_code: 2,
          signal: null,
          background: false,
          raw_output_bytes: 33,
        }),
        "child-alpha",
      ),
    );
    const settledItems = projectTranscriptItems(tr.entries, [], t, copy, tr.subagents, tr);
    view.setItems(settledItems);
    const settledPlain = stripTerminalSequences(view.render(100).join("\n"));
    expect(settledPlain).toContain("$ echo parent");
    expect(settledPlain).toContain("exit 0  100ms");
    expect(settledPlain).toMatch(/\$ pnpm child-test\n\s*\[agent-pha\]/);
    expect(settledPlain).toContain("exit 2  300ms");
  });

  it("treats structured outcomes as authoritative over spoofed stdout and keeps rg exit 1 non-failing", () => {
    const tr = new Transcript({ now: () => 1_000 });
    const t = getMessages("en");
    const copy = getTuiCopy("en");

    // 1. Spoofed `[exit code: 2]` on stdout with authoritative exit_code: 0.
    tr.handle(callRec("spoof-0", "exec_command", { cmd: 'echo "[exit code: 2]"' }, 0));
    tr.handle(partialOut("spoof-0", "start", "", 0));
    tr.handle(
      doneOut("spoof-0", "[exit code: 2]\n", "completed", 15, {
        exit_code: 0,
        signal: null,
        background: false,
        raw_output_bytes: 15,
      }),
    );

    // 2. Spoofed `[exit code: 2]` on legacy trace with metrics but NO command metadata.
    tr.handle(callRec("spoof-legacy", "exec_command", { cmd: "echo hi" }, 20));
    tr.handle(doneOut("spoof-legacy", "hi\n[exit code: 2]\n", "completed", 30));

    // 3. `rg` exit 1 (0 matches) must stay ✓ with neutral exit 1 and 0 matches.
    tr.handle(callRec("rg-zero", "exec_command", { cmd: "rg needle src/" }, 40));
    tr.handle(partialOut("rg-zero", "start", "", 40));
    tr.handle(
      doneOut("rg-zero", "[no output]\n[exit code: 1]\n", "completed", 60, {
        exit_code: 1,
        signal: null,
        background: false,
        raw_output_bytes: 0,
      }),
    );

    // 4. Real failure exit 2 renders ✗ and red exit 2 without duplicating `[exit code: 2]` row.
    tr.handle(callRec("real-fail", "exec_command", { cmd: "tsc" }, 70));
    tr.handle(partialOut("real-fail", "start", "", 70));
    tr.handle(
      doneOut("real-fail", "error TS2322: bad\n[exit code: 2]\n", "completed", 170, {
        exit_code: 2,
        signal: null,
        background: false,
        raw_output_bytes: 33,
      }),
    );

    // 5. Signaled command renders ✗ and signal name.
    tr.handle(callRec("sig-kill", "exec_command", { cmd: "sleep 99" }, 180));
    tr.handle(partialOut("sig-kill", "start", "", 180));
    tr.handle(
      doneOut("sig-kill", "killed\n[terminated by signal SIGTERM]\n", "completed", 280, {
        exit_code: null,
        signal: "SIGTERM",
        background: false,
        raw_output_bytes: 7,
      }),
    );

    const theme = makeColorTheme();
    const fail = statsFail(theme);
    const view = makeView(theme);
    view.setItems(projectTranscriptItems(tr.entries, [], t, copy, tr.subagents, tr));
    const raw = view.render(100).join("\n");
    const plain = stripTerminalSequences(raw);

    expect(plain).toContain('$ echo "[exit code: 2]"');
    expect(plain).toContain("exit 0  15ms");
    expect(plain).toContain("$ echo hi");
    expect(plain).not.toMatch(/\$ echo hi[\s\S]*?failed[\s\S]*?\$ rg needle src\//);
    expect(plain).toContain("$ rg needle src/");
    const rgSection = plain.slice(plain.indexOf("$ rg needle src/"), plain.indexOf("$ tsc"));
    expect(rgSection).toContain("exit 1  20ms | 0 matches");
    expect(raw).not.toContain(fail("exit 1"));
    const tscSection = plain.slice(plain.indexOf("$ tsc"), plain.indexOf("$ sleep 99"));
    expect(tscSection).toContain("exit 2  100ms");
    expect(tscSection).toContain("error TS2322: bad");
    expect(tscSection).not.toContain("[exit code: 2]");
    expect(raw).toContain(fail("exit 2"));
    expect(plain).toContain("$ sleep 99");
    expect(plain).toContain("signal SIGTERM  100ms");
    expect(raw).toContain(fail("signal SIGTERM"));
  });

  it("omits duplicate old read/search counts, shows Ctrl+O expand/collapse, and preserves cache for unchanged tools", () => {
    const tr = new Transcript({ now: () => 1_000 });
    const t = getMessages("en");
    const copy = getTuiCopy("en");

    const fileLines = Array.from({ length: 6 }, (_, i) => `${i + 1}\tconst v${i} = ${i};`).join(
      "\n",
    );
    tr.handle(callRec("r1", "read_file", { file_path: "src/cfg.ts" }, 0));
    tr.handle(partialOut("r1", "start", "", 0));
    tr.handle(doneOut("r1", `${fileLines}\n`, "completed", 12));

    const rgOut = "src/a.ts:1:foo\nsrc/a.ts:2:foo\nsrc/b.ts:5:foo\nsrc/b.ts:8:foo\n";
    tr.handle(callRec("s1", "exec_command", { cmd: "rg foo src/" }, 20));
    tr.handle(partialOut("s1", "start", "", 20));
    tr.handle(
      doneOut("s1", rgOut, "completed", 45, {
        exit_code: 0,
        signal: null,
        background: false,
        raw_output_bytes: Buffer.byteLength(rgOut, "utf8"),
      }),
    );

    const view = makeView(false);
    const items = projectTranscriptItems(tr.entries, [], t, copy, tr.subagents, tr);
    view.setItems(items);

    const collapsed = view.render(100);
    const collapsedPlain = collapsed.join("\n");
    expect(collapsedPlain).toContain("Read src/cfg.ts");
    expect(collapsedPlain).not.toContain("(6 lines)");
    expect(collapsed[0]!.trim()).toMatch(
      /^Read src\/cfg\.ts\s{2,}12ms \| 6 lines \| ctx ~\d+ tok$/,
    );
    expect(collapsedPlain).toContain("$ rg foo src/");
    expect(collapsedPlain).toMatch(/\$ rg foo src\/\s{2,}exit 0  25ms \| 4 matches \(2 files\)/);
    expect(collapsedPlain).not.toContain("4 matches in 2 files");

    // Re-projecting after an unrelated trailing item preserves settled tool cached line refs.
    tr.handle(callRec("extra", "exec_command", { cmd: "echo next" }, 60));
    const afterExtra = projectTranscriptItems(tr.entries, [], t, copy, tr.subagents, tr);
    view.setItems(afterExtra);
    const rerendered = view.render(100);
    expect(rerendered[0]).toBe(collapsed[0]);
    expect(rerendered[1]).toBe(collapsed[1]);

    // Ctrl+O reveals verbatim read_file and rg output while keeping stats + collapse hint inline on one line.
    view.updateRenderOptions({ toolsExpanded: true });
    const expandedLines = view.render(120);
    const expandedPlain = expandedLines.join("\n");
    expect(expandedPlain).toContain("12ms | 6 lines");
    expect(expandedPlain).toContain("const v0 = 0;");
    expect(expandedPlain).toContain("src/b.ts:8:foo");
    const collapseFooter = expandedLines.find((line) => line.includes("Ctrl+O to collapse"));
    expect(collapseFooter).toBeDefined();
    expect(collapseFooter!).toMatch(/12ms \| 6 lines \| Ctrl\+O to collapse\s+ctx ~\d+ tok/);
  });

  it("never fabricates legacy search counts when metrics exist and fails unconfirmed search exit 1", () => {
    const tr = new Transcript({ now: () => 1_000 });
    const t = getMessages("en");
    const copy = getTuiCopy("en");

    // 1. Runtime rejects `find -printf` (result is undefined): summary must not fabricate `3 files`.
    const printfCmd = "find . -maxdepth 0 -printf arbitrary";
    tr.handle(callRec("find-printf", "exec_command", { cmd: printfCmd }, 0));
    tr.handle(partialOut("find-printf", "start", "", 0));
    tr.handle(
      doneOut("find-printf", "alpha\nbeta\ngamma\n", "completed", 15, {
        exit_code: 0,
        signal: null,
        background: false,
        raw_output_bytes: 17,
      }),
    );

    // 2. `find` permissions failure exits 1 with category "search" and result undefined -> failed + red exit 1.
    tr.handle(callRec("find-eperm", "exec_command", { cmd: "find . -type f" }, 20));
    tr.handle(partialOut("find-eperm", "start", "", 20));
    tr.handle(
      doneOut(
        "find-eperm",
        "find: './restricted': Permission denied\n[exit code: 1]\n",
        "completed",
        40,
        {
          exit_code: 1,
          signal: null,
          background: false,
          raw_output_bytes: 40,
        },
      ),
    );

    // 3. `rg` exiting 1 with non-empty stderr/output (not confirmed zero) -> failed + red exit 1.
    tr.handle(callRec("rg-err1", "exec_command", { cmd: "rg needle src/" }, 50));
    tr.handle(partialOut("rg-err1", "start", "", 50));
    tr.handle(
      doneOut("rg-err1", "rg: unreadable file\n[exit code: 1]\n", "completed", 70, {
        exit_code: 1,
        signal: null,
        background: false,
        raw_output_bytes: 20,
      }),
    );

    const items = projectTranscriptItems(tr.entries, [], t, copy, tr.subagents, tr);
    const tools = items.filter((item): item is ToolTranscriptItem => item.kind === "tool");
    expect(tools[0]!.metrics?.result).toBeUndefined();
    expect(tools[1]!.metrics?.category).toBe("search");
    expect(tools[1]!.metrics?.result).toBeUndefined();
    expect(tools[2]!.metrics?.category).toBe("search");
    expect(tools[2]!.metrics?.result).toBeUndefined();

    const theme = makeColorTheme();
    const fail = statsFail(theme);
    const view = makeView(theme);
    view.setItems(items);
    const raw = view.render(100).join("\n");
    const plain = stripTerminalSequences(raw);

    expect(plain).toContain(`$ ${printfCmd}`);
    expect(plain).toContain("exit 0  15ms");
    expect(plain).not.toContain("3 files");
    expect(plain).toContain("alpha");
    expect(plain).toContain("gamma");

    expect(plain).toContain("$ find . -type f");
    expect(plain).toContain("Permission denied");
    expect(plain).toContain("$ rg needle src/");
    expect(plain).toContain("rg: unreadable file");
    expect(raw.split(fail("exit 1")).length - 1).toBe(2);
  });
});
