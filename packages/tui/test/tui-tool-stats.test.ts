import { stripTerminalSequences as strip, visibleWidth } from "@earendil-works/pi-tui";
import type { ToolCallMetrics } from "@prismshadow/penguin-cli-runtime/transcript";
import { describe, expect, it } from "vitest";
import { createScreenTheme } from "../src/screen/theme.js";
import { renderToolStats } from "../src/screen/tool-stats.js";

const color = createScreenTheme(true, { colorDepth: "truecolor", appearance: "dark" });
const plain = createScreenTheme(false);
type P = Partial<ToolCallMetrics>;
const BASE = {
  key: "m:1",
  toolCallId: "c1",
  entryId: 1,
  name: "exec_command",
  category: "command",
  phase: "completed",
  isLive: false,
  fromReplay: false,
  elapsedMs: null,
  outputState: "never",
  hasOutput: false,
  lastOutputAgeMs: null,
  rateBytesPerSec: null,
  receivedOutputBytes: 0,
  approvalPending: false,
} satisfies ToolCallMetrics;

const r = (o: P, loc: "en" | "zh" = "en", th = plain, w = 90) =>
  renderToolStats({ ...BASE, ...o }, w, th, loc);
const rc = (o: P, loc: "en" | "zh" = "en") => r(o, loc, color);
const live = (ms: number, rate: number | null, age: number | null, x?: P): P => ({
  phase: "running",
  isLive: true,
  outputState: "streaming",
  hasOutput: true,
  elapsedMs: ms,
  rateBytesPerSec: rate,
  lastOutputAgeMs: age,
  ...x,
});
const ex = (exitCode: number, elapsedMs: number, rawOutputBytes?: number, x?: P): P => ({
  phase: "exited",
  elapsedMs,
  command: { exitCode, background: false, ...(rawOutputBytes ? { rawOutputBytes } : {}) },
  ...x,
});

describe("renderToolStats", () => {
  it("renders live phase, elapsed, rate, age/never/unknown with semantic colors", () => {
    const en = rc(live(1_400, 12_288, 400));
    expect(en).toContain("\x1b[36mrunning\x1b[0m");
    expect(en).toContain("\x1b[38;2;116;199;212m 12 KiB/s\x1b[0m");
    expect(strip(en)).toBe("  running ·  1.4s ·  12 KiB/s · last  0s ago");
    const q = rc(live(12_300, 0, 6_200, { phase: "quiet", outputState: "quiet" }), "zh");
    expect(q).toContain("\x1b[33m静默\x1b[0m");
    expect(q).toContain("\x1b[33m最近输出  6s 前\x1b[0m");
    expect(strip(q)).toBe("  静默 · 12.3s ·     0 B/s · 最近输出  6s 前");
    const never = r({ phase: "running", isLive: true, elapsedMs: 2_300 });
    expect(never).toBe("  running ·  2.3s · no output");
    const rep = live(5_000, null, null, { phase: "quiet", outputState: "quiet", fromReplay: true });
    expect(r(rep, "zh")).toBe("  静默 ·  5.0s · 最近输出 —");
  });

  it("avoids live jitter and suppresses timers while waiting or awaiting approval", () => {
    const a = r(live(400, 0, 0));
    const b = r(live(12_700, 25_600, 14_000));
    expect(visibleWidth(a)).toBe(visibleWidth(b));
    expect(a.indexOf("·", 12)).toBe(b.indexOf("·", 12));
    for (const phase of ["preparing", "awaiting_approval", "approved"] as const) {
      const approvalPending = phase === "awaiting_approval";
      const out = r({ phase, approvalPending, elapsedMs: 9_500, rateBytesPerSec: 4_096 });
      expect(out).not.toMatch(/\d+s|KiB\/s|ago/);
    }
    expect(r({ phase: "awaiting_approval", approvalPending: true }, "zh")).toBe("  等待批准");
  });

  it("renders settled outcomes, neutral rg exit 1, file/search/MCP/subagent, empty unknown", () => {
    const ok = rc(ex(0, 1_240, 4_300, { rateBytesPerSec: 8_192 }));
    expect(ok).toContain("\x1b[32mexit 0\x1b[0m");
    expect(strip(ok)).toBe("  exit 0 · 1.2s · 4.2 KiB");
    const rgRes = { kind: "search", unit: "matches", count: 0 } as const;
    const rg = rc(ex(1, 18, undefined, { category: "search", result: rgRes }));
    expect(rg).not.toContain("\x1b[31m");
    expect(strip(rg)).toBe("  exit 1 · 18ms · 0 matches");
    expect(rc(ex(1, 25, undefined, { category: "search" }))).toContain("\x1b[31mexit 1\x1b[0m");
    expect(rc(ex(1, 50))).toContain("\x1b[31mexit 1\x1b[0m");
    const bg = { background: true, processId: "proc-7a", rawOutputBytes: 2_048 };
    const bgM = live(60_000, null, 0, {
      phase: "background",
      isLive: false,
      outputState: "settled",
      command: bg,
    });
    expect(r(bgM)).toBe("  background · proc-7a · 1m · 2 KiB");
    expect(r(bgM, "zh")).toBe("  后台运行 · proc-7a · 1m · 2 KiB");
    const diff = { addedLines: 5, removedLines: 2 };
    const edit = rc({ elapsedMs: 14, result: { kind: "file_edit", replacements: 2, diff } });
    expect(edit).toContain("\x1b[32m+5\x1b[0m");
    expect(edit).toContain("\x1b[31m-2\x1b[0m");
    expect(strip(edit)).toBe("  14ms · 2 edits · +5 -2");
    const wr = { kind: "file_write", action: "created", lines: 20, bytes: 512 } as const;
    expect(r({ elapsedMs: 9, result: wr })).toBe("  9ms · created · 20 lines · 512 B");
    const rd = { kind: "file_read", lines: 120, totalLines: 400, hasMore: true } as const;
    expect(r({ elapsedMs: 8, result: rd }, "zh")).toBe("  8ms · 120/400 行");
    const mcp = { server: "gh", tool: "s" };
    const m0: P = { category: "mcp", phase: "waiting_remote", isLive: true, elapsedMs: 2_100, mcp };
    expect(r(m0)).toBe("  waiting remote ·  2.1s · MCP gh/s · no output");
    const subagent = {
      sessionId: "sub-9",
      running: true,
      activeToolCount: 2,
      pendingApprovalCount: 1,
      lastActivityAgeMs: 1_000,
      background: false,
    };
    const subRow = r(live(4_500, null, null, { category: "subagent", subagent }));
    expect(subRow).toBe(
      "  running ·  4.5s · 1 awaiting approval · 2 active tools · active  1s ago · sub-9",
    );
    expect(r({ category: "other" })).toBe("");
  });

  it("sanitizes untrusted metadata, honors NO_COLOR, and never exceeds width", () => {
    const command = { signal: "\x1b[31mSIGTERM\x1b]8;;x\x07\r\nfoo\u202e", background: false };
    const mcp = { server: "s\x1b[2J", tool: "t\n1" };
    const dirty = r({ phase: "signaled", elapsedMs: 300, command, mcp });
    expect(dirty).not.toMatch(/[\x1b\r\n\u202e]/);
    expect(dirty).toContain("signal SIGTERM foo");
    expect(dirty).toContain("MCP s/t 1");
    const sample = live(8_400, 15_360, 2_000);
    for (const loc of ["en", "zh"] as const) {
      expect(r(sample, loc, plain, 2)).toBe("");
      for (const w of [3, 5, 10, 16, 24, 36, 80]) {
        const out = r(sample, loc, color, w);
        const noColor = r(sample, loc, plain, w);
        expect(visibleWidth(out)).toBeLessThanOrEqual(w);
        expect(visibleWidth(noColor)).toBeLessThanOrEqual(w);
        expect(noColor).not.toContain("\x1b");
        if (out) expect(out.startsWith("  ")).toBe(true);
      }
    }
  });
});
