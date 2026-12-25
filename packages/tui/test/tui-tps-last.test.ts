/**
 * Tests settled (`tpsLast`) vs live generation speed propagation, formatting, and cache/equality reactivity:
 * - `SpeedTracker` / `Transcript` / `projectUsage` omit `tpsLast` during active streaming and emit
 *   `tpsLast: true` only when a non-active settled speed exists (e.g. while tools run or idle).
 * - `formatUsageSummary` formats `tpsLast` compactly within the 11-col slot in `en` and `zh`
 *   (including `~` when estimated) while keeping default/synthetic usage without `tpsLast` unchanged.
 * - `buildFooterCacheKey`, `FooterBar`, and `createScreenSync` invalidate when `tpsLast` changes.
 */
import {
  partialText,
  requestBegin,
  requestEnd,
  tokenUsage,
  toolCall,
} from "@prismshadow/penguin-core";
import type { InteractiveSession } from "@prismshadow/penguin-cli-runtime/interactive/session";
import { SpeedTracker, Transcript } from "@prismshadow/penguin-cli-runtime/transcript";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { createScreenSync } from "../src/chrome.js";
import { getTuiCopy } from "../src/copy.js";
import { projectUsage } from "../src/projection.js";
import { getScreenCopy } from "../src/screen/copy.js";
import { FooterBar } from "../src/screen/footer.js";
import { buildFooterCacheKey, formatUsageSummary } from "../src/screen/footer-format.js";
import { createScreenTheme } from "../src/screen/theme.js";
import type {
  FooterState,
  PenguinTuiScreen,
  ScreenState,
  UsageSummary,
} from "../src/screen/types.js";

const BASE_MS = Date.parse("2026-12-14T00:00:00.000Z");

function at<M extends { timestamp: string }>(offsetMs: number, msg: M): M {
  return { ...msg, timestamp: new Date(BASE_MS + offsetMs).toISOString() };
}

describe("settled generation speed (tpsLast)", () => {
  it("propagates tpsLast only for non-active settled speed across streaming, tool execution, and next request", () => {
    const t = new Transcript({ sessionId: "s-tps-last" });

    // Live streaming request: emits live estimated TPS without tpsLast.
    t.handle(at(1000, requestBegin()));
    t.handle(at(1200, partialText("delta", "12345678")));
    t.handle(at(1700, partialText("delta", "12345678901234567890123456789012")));
    const live = projectUsage(t.usage);
    expect(live?.tps).toBeCloseTo(20, 6);
    expect(live?.tpsEstimated).toBe(true);
    expect("tpsLast" in live!).toBe(false);

    // Request ends and tool begins running: settled speed is now marked tpsLast: true.
    const counts = { cache_read: 500, cache_write: 100, output: 261, total: 861 };
    t.handle(at(2150, tokenUsage(counts, counts)));
    t.handle(at(2200, requestEnd("completed")));
    t.handle(
      at(
        2250,
        toolCall({ toolCallId: "tc-1", name: "read_file", arguments: '{"file_path":"a.ts"}' }),
      ),
    );
    const duringTool = projectUsage(t.usage);
    expect(duringTool?.tps).toBeCloseTo(261, 6);
    expect(duringTool?.tpsEstimated).toBe(false);
    expect(duringTool?.tpsLast).toBe(true);

    // Next LLM request begins: tpsLast clears while active (before and after live TPS arrives).
    t.handle(at(3000, requestBegin()));
    t.handle(at(3200, partialText("delta", "abcd")));
    const nextStarting = projectUsage(t.usage);
    expect("tps" in nextStarting!).toBe(false);
    expect("tpsLast" in nextStarting!).toBe(false);

    t.handle(at(3700, partialText("delta", "123456789012345678901234567890123456")));
    const nextLive = projectUsage(t.usage);
    expect(nextLive?.tps).toBeGreaterThan(0);
    expect(nextLive?.tpsEstimated).toBe(true);
    expect("tpsLast" in nextLive!).toBe(false);
  });

  it("sets tpsLast for whole-request settled fallback and omits it when only TTFT settles", () => {
    const tracker = new SpeedTracker();

    // Whole-request fallback (no streaming delta -> estimated settled speed).
    tracker.onRequestBegin(1000);
    tracker.onTokenUsage({
      type: "token_usage",
      request: { cache_read: 0, cache_write: 100, output: 42, total: 142 },
      session: { cache_read: 0, cache_write: 100, output: 42, total: 142 },
    });
    tracker.onRequestEnd("completed", 2000);
    const fallback = tracker.snapshot();
    expect(fallback?.tps).toBeCloseTo(42, 6);
    expect(fallback?.tpsEstimated).toBe(true);
    expect(fallback?.tpsLast).toBe(true);

    // Request with TTFT only (no output tokens): clears lastTps and omits tpsLast.
    tracker.onRequestBegin(3000);
    tracker.onDelta(3150, "hi");
    tracker.onRequestEnd("completed", 3500);
    const ttftOnly = tracker.snapshot();
    expect(ttftOnly?.ttftMs).toBe(150);
    expect("tps" in ttftOnly!).toBe(false);
    expect("tpsLast" in ttftOnly!).toBe(false);
  });

  it("formats tpsLast compactly within 11 cols in en/zh while preserving default live formatting", () => {
    const theme = createScreenTheme(false);
    const en = getScreenCopy("en");
    const zh = getScreenCopy("zh");

    // Default/live without tpsLast stays unchanged.
    const live = formatUsageSummary({ tps: 261, tpsEstimated: false }, en, theme);
    expect(live.tps?.plain).toBe("261 tok/s");
    expect(live.tpsLast).toBeUndefined();

    const liveEst = formatUsageSummary({ tps: 62.4, tpsEstimated: true }, en, theme);
    expect(liveEst.tps?.plain).toBe("~62.4 tok/s");
    expect(liveEst.tpsLast).toBeUndefined();

    // Settled tpsLast distinguishes last vs live and stays within the 11-col TPS slot.
    const cases: readonly {
      usage: UsageSummary;
      en: string;
      zh: string;
    }[] = [
      { usage: { tps: 261, tpsLast: true }, en: "last 261/s", zh: "上次 261/s" },
      {
        usage: { tps: 261, tpsEstimated: true, tpsLast: true },
        en: "last ~261/s",
        zh: "上次 ~261/s",
      },
      { usage: { tps: 42.3, tpsLast: true }, en: "last 42.3/s", zh: "上次 42.3/s" },
      {
        usage: { tps: 42.3, tpsEstimated: true, tpsLast: true },
        en: "last ~42/s",
        zh: "上次 ~42/s",
      },
      {
        usage: { tps: 9.4, tpsEstimated: true, tpsLast: true },
        en: "last ~9.4/s",
        zh: "上次 ~9.4/s",
      },
    ];

    for (const c of cases) {
      const enFmt = formatUsageSummary(c.usage, en, theme);
      const zhFmt = formatUsageSummary(c.usage, zh, theme);
      expect(enFmt.tps?.plain).toBe(c.en);
      expect(zhFmt.tps?.plain).toBe(c.zh);
      expect(enFmt.tpsLast).toBe(true);
      expect(zhFmt.tpsLast).toBe(true);
      expect(visibleWidth(enFmt.tps!.plain)).toBeLessThanOrEqual(11);
      expect(visibleWidth(zhFmt.tps!.plain)).toBeLessThanOrEqual(11);
    }
  });

  it("invalidates footer cache, FooterBar, and screen sync equality when tpsLast toggles", () => {
    const copy = getScreenCopy("en");
    const theme = createScreenTheme(false);
    const liveState: FooterState = {
      agent: "default",
      model: "claude-sonnet-4-6",
      usage: { tps: 261, tpsEstimated: false, ttftMs: 420 },
    };
    const lastState: FooterState = {
      ...liveState,
      usage: { tps: 261, tpsEstimated: false, tpsLast: true, ttftMs: 420 },
    };

    expect(buildFooterCacheKey(liveState, "busy", "en", true, false, false, null)).not.toBe(
      buildFooterCacheKey(lastState, "busy", "en", true, false, false, null),
    );

    const footer = new FooterBar(liveState, theme, copy, () => 24);
    const liveLines = footer.render(120);
    expect(stripTerminalSequences(liveLines[2]!)).toContain("261 tok/s");

    footer.update(lastState, "busy", copy);
    const lastLines = footer.render(120);
    expect(lastLines).not.toBe(liveLines);
    const plainLast = stripTerminalSequences(lastLines[2]!);
    expect(plainLast).toContain("last 261/s");
    expect(visibleWidth(plainLast)).toBeLessThanOrEqual(120);

    // Screen sync equality (`sameUsage`) emits a footer patch when only `tpsLast` changes.
    let speed = {
      tps: 40,
      tpsEstimated: true as boolean | undefined,
      tpsLast: undefined as true | undefined,
    };
    const transcript = new Transcript({ sessionId: "s-sync-tps-last" });
    const baseSnapshot = transcript.snapshot();
    transcript.snapshot = () => ({
      ...baseSnapshot,
      usage: {
        ...baseSnapshot.usage,
        hasUsage: true,
        hasMainUsage: true,
        sessionTotal: 100,
        totalTokens: 100,
        sessionBuckets: { cacheRead: 0, cacheWrite: 60, output: 40, total: 100 },
        speed: {
          tps: speed.tps,
          ...(speed.tpsEstimated !== undefined ? { tpsEstimated: speed.tpsEstimated } : {}),
          ...(speed.tpsLast === true ? { tpsLast: true } : {}),
        },
      },
    });
    const session = {
      sessionId: "s-sync-tps-last",
      agentId: "default",
      pending: null,
      composerModes: new Set<string>(),
      banner: { connectionLabel: "local", workspace: "", agent: "default" },
      session: {
        sessionId: "s-sync-tps-last",
        agent: "default",
        agentId: "default",
        provider: "anthropic",
        modelId: "claude-sonnet-4-6",
        status: "running",
        workspace: "",
        approvalMode: "read-only",
      },
      client: {
        conn: {
          baseUrl: "http://127.0.0.1:0",
          loopback: true,
          fromRoot: true,
          autoStarted: false,
          root: "",
        },
      },
    } as unknown as InteractiveSession;
    const updates: ScreenState[] = [];
    const localNotices: readonly never[] = [];
    const pluginModes: readonly never[] = [];
    const stubScreen = {
      update: (patch: ScreenState) => updates.push(patch),
      setCommands: () => {},
    } as unknown as PenguinTuiScreen;
    const sync = createScreenSync({
      version: "0.2.22",
      t: getMessages("en"),
      copy: getTuiCopy("en"),
      getScreen: () => stubScreen,
      getSession: () => session,
      getTranscript: () => transcript,
      getLocalNotices: () => localNotices,
      getCachedModels: () => undefined,
      getPluginModes: () => pluginModes,
      getActivityOverride: () => null,
      isRemote: () => true,
      isLeaving: () => false,
    });
    sync.buildInitialState({ toolsExpanded: false });
    sync.sync();
    const countBefore = updates.length;
    // Unchanged usage emits no duplicate update.
    sync.sync();
    expect(updates.length).toBe(countBefore);
    // Same numeric tps + tpsEstimated, only tpsLast flips undefined -> true.
    speed = { tps: 40, tpsEstimated: true, tpsLast: true };
    sync.sync();
    expect(updates.length).toBe(countBefore + 1);
    expect(updates.at(-1)?.footer?.usage?.tpsLast).toBe(true);
    sync.cancelPending();
  });
});
