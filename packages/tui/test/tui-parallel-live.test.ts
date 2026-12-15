/**
 * Mounted `createTuiScreen` regression tests for live per-tool polling when the
 * status spinner is not ticking (parallel tool running while another approval is
 * visible, idle/no-spinner mode, settlement stop, and stop/suspend/dispose cleanup).
 */
import { stripTerminalSequences, type Terminal } from "@earendil-works/pi-tui";
import {
  partialToolCallOutput,
  toolCall,
  toolCallOutput,
  type AmspRecord,
  type ToolOutputCommandMeta,
  type ToolStatus,
} from "@prismshadow/penguin-core";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { Transcript, type ToolCallMetrics } from "@prismshadow/penguin-cli-runtime/transcript";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getTuiCopy } from "../src/copy.js";
import { projectTranscriptItems } from "../src/projection.js";
import { createTuiScreen, type PenguinTuiScreen } from "../src/screen/index.js";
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

const activeScreens: PenguinTuiScreen[] = [];
afterEach(async () => {
  vi.useRealTimers();
  while (activeScreens.length > 0) await activeScreens.pop()!.dispose();
});

describe("TUI live tool polling when spinner is not ticking", () => {
  it("ticks approved tool A elapsed/rate/quiet live while parallel approval B is visible without new deltas", async () => {
    vi.useFakeTimers();
    let nowMono = 2_000;
    const tr = new Transcript({ now: () => nowMono });
    const t = getMessages("en");
    const copy = getTuiCopy("en");

    // Two parallel commands: A is approved and running (emits 2 KiB then goes quiet),
    // while B is still awaiting approval.
    tr.handle(callRec("cmd-a", "exec_command", { cmd: "pnpm test" }, 100));
    tr.handle(callRec("cmd-b", "exec_command", { cmd: "rm -rf dist" }, 100));
    tr.handle(partialOut("cmd-a", "start", "", 100));
    tr.handle(partialOut("cmd-a", "delta", `${"a".repeat(2047)}\n`, 100));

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

    // In normal mode with active spinner, only the spinner timer runs (no duplicate poller).
    expect(vi.getTimerCount()).toBe(1);

    // Show inline approval for B: this hides ActivityBar and stops the status spinner.
    const approvalB = screen.requestApproval({
      id: "cmd-b",
      toolName: "exec_command",
      payload: "rm -rf dist",
    });

    const frame0 = stripTerminalSequences(screen.getRenderedLines(90).join("\n"));
    expect(frame0).toContain("Run this command?");
    expect(frame0).toContain("rm -rf dist");
    expect(frame0).not.toContain("Running...");
    expect(frame0).toContain("▸ pnpm test");
    expect(frame0).toContain("running ·  0.0s · 2.0 KiB/s · last  0s ago");
    // Spinner stopped, replaced by single live-tool polling timer.
    expect(vi.getTimerCount()).toBe(1);

    // Advance monotonic clock + 220ms (~4-5fps) with ZERO deltas and ZERO screen.update().
    term.writes.length = 0;
    nowMono = 2_400;
    await vi.advanceTimersByTimeAsync(220);
    const written1 = stripTerminalSequences(term.writes.join(""));
    expect(written1).toContain("0.4s");
    const frame1 = stripTerminalSequences(screen.getRenderedLines(90).join("\n"));
    expect(frame1).toContain("Run this command?");
    expect(frame1).toContain("running ·  0.4s · 2.0 KiB/s · last  0s ago");

    // Advance past 1s rate window and 5s quiet threshold while approval B is still open.
    term.writes.length = 0;
    nowMono = 7_600;
    await vi.advanceTimersByTimeAsync(220);
    const written2 = stripTerminalSequences(term.writes.join(""));
    expect(written2).toContain("quiet");
    expect(written2).toContain("5.6s");
    const frame2 = stripTerminalSequences(screen.getRenderedLines(90).join("\n"));
    expect(frame2).toContain("Run this command?");
    expect(frame2).toContain("quiet ·  5.6s ·     0 B/s · last  5s ago");

    // Resolving approval B restores spinner and stops fallback live-tool polling (still 1 timer).
    screen.clearApproval();
    await approvalB;
    expect(vi.getTimerCount()).toBe(1);

    // Settle both tools and return to idle -> zero timers, zero idle polling.
    tr.handle(
      doneOut("cmd-a", `${"a".repeat(2047)}\n`, "completed", 5_700, {
        exit_code: 0,
        signal: null,
        background: false,
        raw_output_bytes: 2048,
      }),
    );
    tr.handle(
      doneOut("cmd-b", "", "completed", 5_700, {
        exit_code: 0,
        signal: null,
        background: false,
        raw_output_bytes: 0,
      }),
    );
    screen.update({
      items: projectTranscriptItems(tr.entries, [], t, copy, tr.subagents, tr),
      activity: { status: "idle" },
    });
    screen.renderNow();
    expect(vi.getTimerCount()).toBe(0);

    term.writes.length = 0;
    nowMono = 15_000;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(term.writes).toHaveLength(0);
  });

  it("polls live tools with no spinner/idle activity and stops immediately when getMetrics settles", async () => {
    vi.useFakeTimers();
    let elapsedMs = 0;
    let settled = false;
    const baseMetrics: ToolCallMetrics = {
      key: "root:c1",
      toolCallId: "c1",
      entryId: 1,
      name: "exec_command",
      category: "command",
      phase: "completed",
      isLive: false,
      fromReplay: false,
      elapsedMs: null,
      outputState: "streaming",
      hasOutput: true,
      lastOutputAgeMs: 0,
      rateBytesPerSec: null,
      receivedOutputBytes: 1024,
      approvalPending: false,
    };
    const sampler = vi.fn((): ToolCallMetrics => {
      if (settled) {
        return {
          ...baseMetrics,
          phase: "exited",
          isLive: false,
          elapsedMs,
          command: { exitCode: 0, background: false },
        };
      }
      return {
        ...baseMetrics,
        phase: "running",
        isLive: true,
        elapsedMs,
        rateBytesPerSec: elapsedMs < 1_000 ? 1024 : 0,
        lastOutputAgeMs: elapsedMs,
      };
    });

    const item: ToolTranscriptItem = {
      id: "tool-1",
      kind: "tool",
      name: "exec_command",
      summary: "pnpm build",
      status: "running",
      getMetrics: sampler,
    };

    const term = createStubTerminal(90, 24);
    const screen = createTuiScreen({
      terminal: term,
      color: false,
      spinnerIntervalMs: 0,
      initialState: {
        items: [item],
        activity: { status: "idle" },
      },
    });
    activeScreens.push(screen);

    // Never polls before start().
    expect(vi.getTimerCount()).toBe(0);

    screen.start();
    expect(vi.getTimerCount()).toBe(1);

    // Live updates tick at ~4-5fps with no spinner and no deltas.
    term.writes.length = 0;
    elapsedMs = 600;
    await vi.advanceTimersByTimeAsync(220);
    expect(stripTerminalSequences(term.writes.join(""))).toContain("0.6s");

    // When getMetrics transitions to settled on its own, next render settles and stops polling.
    settled = true;
    elapsedMs = 1_200;
    await vi.advanceTimersByTimeAsync(220);
    expect(stripTerminalSequences(screen.getRenderedLines(90).join("\n"))).toContain(
      "exit 0 · 1.2s",
    );
    expect(vi.getTimerCount()).toBe(0);

    sampler.mockClear();
    term.writes.length = 0;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sampler).not.toHaveBeenCalled();
    expect(term.writes).toHaveLength(0);
  });

  it("does not poll when idle with no live tools and cleans up polling on suspend, stop, and dispose", async () => {
    vi.useFakeTimers();
    let elapsedMs = 100;
    const sampler = vi.fn((): ToolCallMetrics => ({
      key: "root:c2",
      toolCallId: "c2",
      entryId: 2,
      name: "exec_command",
      category: "command",
      phase: "running",
      isLive: true,
      fromReplay: false,
      elapsedMs,
      outputState: "streaming",
      hasOutput: true,
      lastOutputAgeMs: 0,
      rateBytesPerSec: 512,
      receivedOutputBytes: 512,
      approvalPending: false,
    }));

    const term = createStubTerminal(90, 24);
    const screen = createTuiScreen({
      terminal: term,
      color: false,
      spinnerIntervalMs: 0,
      initialState: {
        items: [{ id: "u1", kind: "user", text: "hello" }],
        activity: { status: "idle" },
      },
    });
    activeScreens.push(screen);
    screen.start();

    // No live tools -> zero polling timers even when approval is open.
    expect(vi.getTimerCount()).toBe(0);
    const idleApproval = screen.requestApproval({
      id: "a1",
      toolName: "exec_command",
      payload: "ls",
    });
    expect(vi.getTimerCount()).toBe(0);

    // Upserting a live tool while approval is open starts polling.
    screen.upsertItem({
      id: "tool-live",
      kind: "tool",
      name: "exec_command",
      summary: "sleep 10",
      status: "running",
      getMetrics: sampler,
    });
    expect(vi.getTimerCount()).toBe(1);

    // suspend() stops polling cleanly; resume() restarts it.
    screen.suspend();
    expect(vi.getTimerCount()).toBe(0);
    sampler.mockClear();
    term.writes.length = 0;
    elapsedMs = 500;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sampler).not.toHaveBeenCalled();
    expect(term.writes).toHaveLength(0);

    screen.resume();
    expect(vi.getTimerCount()).toBe(1);
    term.writes.length = 0;
    elapsedMs = 900;
    await vi.advanceTimersByTimeAsync(220);
    expect(stripTerminalSequences(term.writes.join(""))).toContain("0.9s");

    // stop() stops polling cleanly; start() restarts it.
    screen.stop();
    expect(vi.getTimerCount()).toBe(0);
    sampler.mockClear();
    term.writes.length = 0;
    elapsedMs = 1_400;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sampler).not.toHaveBeenCalled();
    expect(term.writes).toHaveLength(0);

    screen.start();
    expect(vi.getTimerCount()).toBe(1);

    // dispose() stops polling permanently.
    await screen.dispose();
    await idleApproval;
    expect(vi.getTimerCount()).toBe(0);
    sampler.mockClear();
    term.writes.length = 0;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sampler).not.toHaveBeenCalled();
    expect(term.writes).toHaveLength(0);
  });
});
