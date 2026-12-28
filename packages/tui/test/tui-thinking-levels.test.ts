/**
 * Model-specific `/thinking` levels in PenguinHarness TUI (`runTui`, `commands`, `pickers`,
 * `chrome`, `model-actions`).
 *
 * Scenarios:
 * - Given a model reporting >= 2 distinct thinking levels, `/thinking` argument completions offer
 *   only those levels (with zero per-keystroke `GET /models` calls), bare `/thinking` opens a
 *   filtered picker using the cached model list (showing model-specific choices when picking the
 *   current level), and `Shift+Tab` cycles strictly through those levels before and after
 *   switching to another model with a different ladder.
 * - Given an explicit `/thinking <level>` for any of the six generic levels — including `"none"`
 *   and levels unlisted on the active model — the command still succeeds, holds/pins the requested
 *   level unchanged, displays the shared outcome's `appliedNote` alongside `thinkingHeld` (footer
 *   flash) or `thinkingSet` (transcript info), keeps the picker filtered while preselecting the
 *   effective applied level (confirming it displays `thinkingCurrent` + `appliedNote` without
 *   patching), and cycles from the unlisted pin into the model's filtered ladder on `Shift+Tab`.
 * - Given a model with fewer than two known thinking levels (absent `thinking`, a single level, or
 *   empty/withheld levels), argument completions, picker items, and `Shift+Tab` cycling all fall
 *   back to the full six-level `DEFAULT_CHAT_THINKING_LEVELS` ladder (including `"none"`), while
 *   explicit pins still report `appliedNote` when the model remaps them.
 * - Given a resumed Session whose `GET /models` fetch is delayed, an overlay or approval arriving
 *   before the fetch settles cancels the stale `/thinking` picker or `Shift+Tab` cycle without
 *   opening the picker or sending `PATCH /sessions/:id`; rapid `Shift+Tab` presses serialize in
 *   order and drop queued steps after `/agent` changes the session generation.
 */
import type { Terminal } from "@earendil-works/pi-tui";
import {
  assistantText,
  DEFAULT_CHAT_THINKING_LEVELS,
  taskBegin,
  taskEnd,
  toolCall,
  userText,
  type DefaultChatThinkingLevel,
} from "@prismshadow/penguin-core";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InteractiveLaunchOptions } from "@prismshadow/penguin-cli-runtime/interactive/types";
import { FakeServer } from "@prismshadow/penguin-cli-runtime/testing";
import { runTui, type TuiRuntimeOptions } from "../src/app.js";
import { resolveThinkingLevels } from "../src/chrome.js";
import { buildTuiSlashCommands } from "../src/commands.js";
import { getTuiCopy } from "../src/copy.js";
import { nextThinkingLevel } from "../src/model-actions.js";
import { buildThinkingPickerOptions } from "../src/pickers.js";
import { fullscreenPlainText } from "./tui-frame.js";

const t = getMessages("en");
/** Strips the optional leading `[thinking] ` prefix omitted when the footer flash cannot fit it. */
const stripThinkingPrefix = (message: string): string => message.replace(/^\[thinking\]\s+/, "");
const KEYED = { apiKeySource: "provider", baseUrlSource: "none", clientTypeSource: "none" };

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

  outputSince(offset: number): string {
    return fullscreenPlainText(this.writes.slice(offset).join(""));
  }

  normalizedSince(offset: number): string {
    return this.outputSince(offset).replace(/\s+/g, " ");
  }

  plainNormalized(): string {
    return this.normalizedSince(0);
  }
}

function launchTui(
  opts: Partial<InteractiveLaunchOptions> = {},
  runtime: Omit<TuiRuntimeOptions, "terminal" | "out"> = {},
) {
  const term = new FakeTerminal();
  const done = runTui(
    {
      approvalMode: "allow-all",
      verbose: false,
      ...opts,
    },
    t,
    {
      terminal: term,
      out: { write: () => true },
      color: false,
      spinnerIntervalMs: 0,
      approvalGuardMs: 0,
      processHooks: false,
      ...runtime,
    },
  );
  return { term, done };
}

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

let server: FakeServer;
let uninstall: () => void;

beforeEach(() => {
  server = new FakeServer();
  uninstall = server.install();
});

afterEach(() => {
  uninstall();
  vi.restoreAllMocks();
});

describe("TUI model-specific thinking helpers", () => {
  it("constrains completions, picker items, and cycling to >= 2 model levels and falls back to all six otherwise", () => {
    let levels: readonly DefaultChatThinkingLevel[] = resolveThinkingLevels({
      levels: ["low", "high"],
      appliesAs: { none: "low", medium: "high", xhigh: "high", max: "high" },
    });
    expect(levels).toEqual(["low", "high"]);

    const cmd = buildTuiSlashCommands({
      copy: getTuiCopy("en"),
      getModels: () => [],
      getThinkingLevels: () => levels,
    }).find((c) => c.name === "thinking");
    if (!cmd?.getArgumentCompletions) throw new Error("missing /thinking command");

    expect(cmd.argumentHint).toBe("[low|high]");
    expect(cmd.getArgumentCompletions("")).toEqual([
      { value: "low", label: "low" },
      { value: "high", label: "high" },
    ]);
    expect(cmd.getArgumentCompletions("n")).toBeNull();
    expect(cmd.getArgumentCompletions("h")).toEqual([{ value: "high", label: "high" }]);

    // Picker omits unlisted initialSelectedId cleanly while listing only supported levels.
    const filteredPicker = buildThinkingPickerOptions("xhigh", getTuiCopy("en"), levels);
    expect(filteredPicker.items.map((item) => item.value)).toEqual(["low", "high"]);
    expect(filteredPicker.initialSelectedId).toBeUndefined();
    expect(filteredPicker.items.some((item) => item.current)).toBe(false);

    // Cycling wraps strictly inside the model's ladder and resets unlisted levels to the first.
    expect(nextThinkingLevel(undefined, levels)).toBe("low");
    expect(nextThinkingLevel("low", levels)).toBe("high");
    expect(nextThinkingLevel("high", levels)).toBe("low");
    expect(nextThinkingLevel("medium", levels)).toBe("low");

    // Fewer than 2 distinct levels (undefined, empty, single, duplicate) fall back to all 6 including "none".
    for (const fallbackFacts of [
      undefined,
      { levels: [], appliesAs: {} },
      { levels: ["high"], appliesAs: { none: "high" } },
      { levels: ["low", "low"], appliesAs: {} },
    ]) {
      expect(resolveThinkingLevels(fallbackFacts)).toEqual(DEFAULT_CHAT_THINKING_LEVELS);
    }

    // Dynamic getter updates completions immediately when the active model's levels change.
    levels = resolveThinkingLevels(undefined);
    expect(cmd.getArgumentCompletions("")).toEqual(
      DEFAULT_CHAT_THINKING_LEVELS.map((level) => ({ value: level, label: level })),
    );
    expect(nextThinkingLevel(undefined, levels)).toBe("none");
    expect(nextThinkingLevel("max", levels)).toBe("none");
  });
});

describe("runTui: model-specific /thinking picker, cycling, completions, fallback, and appliedNote", () => {
  it("filters picker, Shift+Tab cycle, and Tab completions per model without per-keystroke GET /models", async () => {
    server.defaultModel = { provider: "p1", modelId: "m-narrow" };
    server.projectModels = [
      {
        provider: "p1",
        modelId: "m-narrow",
        effective: KEYED,
        isDefault: true,
        thinking: {
          derived: ["low", "high"],
          levels: ["low", "high"],
          appliesAs: {
            none: "low",
            low: "low",
            medium: "high",
            high: "high",
            xhigh: "high",
            max: "high",
          },
        },
      },
      {
        provider: "p2",
        modelId: "m-wide",
        effective: KEYED,
        thinking: {
          derived: ["none", "low", "medium", "high"],
          levels: ["none", "low", "medium", "high"],
          appliesAs: {
            none: "none",
            low: "low",
            medium: "medium",
            high: "high",
            xhigh: "high",
            max: "high",
          },
        },
      },
    ];
    server.onTask = () => [taskBegin(), userText("ping"), assistantText("pong"), taskEnd()];

    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    const modelGets = (): number =>
      server.requests.filter((r) => r.method === "GET" && r.path.endsWith("/models")).length;
    const getsAfterBoot = modelGets();

    // Bare `/thinking` uses cached model list (0 extra GET /models) and lists only `low` and `high`.
    const markPicker = tui.term.mark();
    tui.term.pasteAndSubmit("/thinking");
    await vi.waitFor(() => expect(tui.term.outputSince(markPicker)).toContain("Thinking level"));
    expect(modelGets()).toBe(getsAfterBoot);
    const pickerFrame = tui.term.outputSince(markPicker);
    expect(pickerFrame).toContain("low");
    expect(pickerFrame).toContain("high");
    expect(pickerFrame).not.toContain("medium");
    expect(pickerFrame).not.toContain("xhigh");
    expect(pickerFrame).not.toContain("none");

    // Pressing Down once moves directly from `low` (index 0) to `high` (index 1); Enter holds `high`.
    const markPickHigh = tui.term.mark();
    tui.term.send("\x1b[B");
    tui.term.send("\r");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markPickHigh)).toContain(t.thinkingHeld("high")),
    );

    // Reopening `/thinking` and confirming the already-current `high` displays model-specific choices with 0 extra GET /models.
    const getsBeforeSame = modelGets();
    const markReopen = tui.term.mark();
    tui.term.pasteAndSubmit("/thinking");
    await vi.waitFor(() => expect(tui.term.outputSince(markReopen)).toContain("Thinking level"));
    expect(modelGets()).toBe(getsBeforeSame);
    const markSame = tui.term.mark();
    tui.term.send("\r");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markSame)).toContain(
        t.thinkingCurrent("high", ["low", "high"]),
      ),
    );
    expect(modelGets()).toBe(getsBeforeSame);

    // Shift+Tab cycles strictly inside `["low", "high"]`: high -> low -> high.
    const markCycle1 = tui.term.mark();
    tui.term.send("\x1b[Z");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markCycle1)).toContain(t.thinkingHeld("low")),
    );
    const markCycle2 = tui.term.mark();
    tui.term.send("\x1b[Z");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markCycle2)).toContain(t.thinkingHeld("high")),
    );

    // Typing `/thinking ` completions must not issue GET /models requests; `l` completes to `low`, while unlisted `n` does not complete.
    const getsBeforeLowTab = modelGets();
    tui.term.type("/thinking l");
    await flushMicrotasks();
    tui.term.send("\t");
    await flushMicrotasks();
    expect(modelGets()).toBe(getsBeforeLowTab);
    const markTabLow = tui.term.mark();
    tui.term.send("\r");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markTabLow)).toContain(t.thinkingHeld("low")),
    );

    const getsBeforeUnlistedTab = modelGets();
    tui.term.type("/thinking n");
    await flushMicrotasks();
    tui.term.send("\t");
    await flushMicrotasks();
    expect(modelGets()).toBe(getsBeforeUnlistedTab);
    const markUnlistedComplete = tui.term.mark();
    tui.term.send("\r"); // submits `/thinking n` (did not complete to `none`)
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markUnlistedComplete)).toContain(t.thinkingInvalid("n")),
    );

    // Switch to m-wide (`none|low|medium|high`) via Ctrl+P: Shift+Tab advances low -> medium, and `/thinking n` completes to `none`.
    const markSwitch = tui.term.mark();
    tui.term.send("\x10");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markSwitch)).toContain(t.switchModelHeld("m-wide (p2)")),
    );

    const markWideCycle = tui.term.mark();
    tui.term.send("\x1b[Z");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markWideCycle)).toContain(
        stripThinkingPrefix(t.thinkingHeld("medium")),
      ),
    );

    const getsBeforeWideTab = modelGets();
    tui.term.type("/thinking n");
    await flushMicrotasks();
    tui.term.send("\t");
    await flushMicrotasks();
    expect(modelGets()).toBe(getsBeforeWideTab);
    const markWideNone = tui.term.mark();
    tui.term.send("\r");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markWideNone)).toContain(t.thinkingHeld("none")),
    );

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("accepts explicit unlisted levels (all six including none), shows appliedNote on pending and live Sessions, preserves pin on preselected picker confirm, and cycles via Shift+Tab", async () => {
    server.defaultModel = { provider: "p1", modelId: "m-narrow" };
    server.projectModels = [
      {
        provider: "p1",
        modelId: "m-narrow",
        effective: KEYED,
        isDefault: true,
        thinking: {
          derived: ["low", "high"],
          levels: ["low", "high"],
          appliesAs: {
            none: "low",
            low: "low",
            medium: "high",
            high: "high",
            xhigh: "high",
            max: "high",
          },
        },
      },
    ];
    server.onTask = () => [taskBegin(), userText("go"), assistantText("done"), taskEnd()];

    const tui = launchTui({ provider: "p1", modelId: "m-narrow" });
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    // Pending session: `/thinking medium` holds `"medium"` AND renders both thinkingHeld and appliedNote.
    const markHeldMedium = tui.term.mark();
    tui.term.pasteAndSubmit("/thinking medium");
    await vi.waitFor(() => {
      const out = tui.term.normalizedSince(markHeldMedium);
      expect(out).toContain(stripThinkingPrefix(t.thinkingHeld("medium")));
      expect(out).toContain(t.thinkingApplied("medium", "high"));
    });

    // Pending session: `/thinking none` holds `"none"` with its appliedNote (`none -> low`).
    const markHeldNone = tui.term.mark();
    tui.term.pasteAndSubmit("/thinking none");
    await vi.waitFor(() => {
      const out = tui.term.normalizedSince(markHeldNone);
      expect(out).toContain(t.thinkingHeld("none"));
      expect(out).toContain(t.thinkingApplied("none", "low"));
    });

    // First message creates Session and pins `"none"` verbatim.
    tui.term.pasteAndSubmit("go");
    await vi.waitFor(() => expect(server.sessions.size).toBe(1));
    await vi.waitFor(() => expect(tui.term.plainNormalized()).toContain("done"));
    const [session] = [...server.sessions.values()];
    expect(session!.patches).toEqual([{ thinkingLevel: "none" }]);

    // Live session: explicit `/thinking xhigh` sends PATCH verbatim and displays thinkingSet + appliedNote.
    const markLiveXhigh = tui.term.mark();
    tui.term.pasteAndSubmit("/thinking xhigh");
    await vi.waitFor(() => {
      const out = tui.term.normalizedSince(markLiveXhigh);
      expect(out).toContain(t.thinkingSet("xhigh"));
      expect(out).toContain(t.thinkingApplied("xhigh", "high"));
    });
    expect(session!.thinkingLevel).toBe("xhigh");
    expect(session!.patches).toEqual([{ thinkingLevel: "none" }, { thinkingLevel: "xhigh" }]);

    // Opening `/thinking` while pinned to unlisted `"xhigh"` (which applies as `"high"`) lists only
    // `[low, high]` with effective `"high"` preselected (from `appliesAs`). Confirming with Enter
    // (no arrows) displays thinkingCurrent + appliedNote and keeps `"xhigh"` pinned with no new PATCH.
    const markPicker = tui.term.mark();
    tui.term.pasteAndSubmit("/thinking");
    await vi.waitFor(() => expect(tui.term.outputSince(markPicker)).toContain("Thinking level"));
    const pickerFrame = tui.term.outputSince(markPicker);
    expect(pickerFrame).toContain("low");
    expect(pickerFrame).toContain("high");

    const markConfirm = tui.term.mark();
    tui.term.send("\r");
    await vi.waitFor(() => {
      const out = tui.term.normalizedSince(markConfirm);
      expect(out).toContain(t.thinkingCurrent("xhigh", ["low", "high"]));
      expect(out).toContain(t.thinkingApplied("xhigh", "high"));
    });
    await flushMicrotasks();
    expect(session!.thinkingLevel).toBe("xhigh");
    expect(session!.patches).toEqual([{ thinkingLevel: "none" }, { thinkingLevel: "xhigh" }]);

    // Shift+Tab from unlisted `"xhigh"` cycles to `low` and patches the live Session.
    const markCycle = tui.term.mark();
    tui.term.send("\x1b[Z");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markCycle)).toContain(t.thinkingSet("low")),
    );
    expect(session!.thinkingLevel).toBe("low");
    expect(session!.patches).toEqual([
      { thinkingLevel: "none" },
      { thinkingLevel: "xhigh" },
      { thinkingLevel: "low" },
    ]);

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("falls back to all six levels when fewer than two are known while still displaying appliedNote on remap", async () => {
    server.defaultModel = { provider: "p1", modelId: "m-single" };
    server.projectModels = [
      {
        provider: "p1",
        modelId: "m-single",
        effective: KEYED,
        isDefault: true,
        thinking: {
          derived: ["high"],
          levels: ["high"],
          appliesAs: {
            none: "high",
            low: "high",
            medium: "high",
            high: "high",
            xhigh: "high",
            max: "high",
          },
        },
      },
    ];

    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    // Bare `/thinking` falls back to all six levels including `"none"` and `"max"`.
    const markPicker = tui.term.mark();
    tui.term.pasteAndSubmit("/thinking");
    await vi.waitFor(() => expect(tui.term.outputSince(markPicker)).toContain("Thinking level"));
    const pickerFrame = tui.term.outputSince(markPicker);
    for (const level of DEFAULT_CHAT_THINKING_LEVELS) {
      expect(pickerFrame).toContain(level);
    }
    tui.term.send("\x1b"); // close picker

    // Shift+Tab cycles through the six-level fallback starting at `"none"`, and reports appliedNote (`none -> high`).
    const markCycle1 = tui.term.mark();
    tui.term.send("\x1b[Z");
    await vi.waitFor(() => {
      const out = tui.term.normalizedSince(markCycle1);
      expect(out).toContain(t.thinkingHeld("none"));
      expect(out).toContain(t.thinkingApplied("none", "high"));
    });

    const markCycle2 = tui.term.mark();
    tui.term.send("\x1b[Z");
    await vi.waitFor(() =>
      expect(tui.term.normalizedSince(markCycle2)).toContain(t.thinkingHeld("low")),
    );

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("guards stale async /thinking picker and Shift+Tab cycle behind delayed GET /models and serializes cycle queue across /agent", async () => {
    server.agents = [
      {
        agentId: "default_agent",
        name: "Default Agent",
        description: "",
        sessionCount: 1,
        activeSessionCount: 0,
        sessionActivity: [],
      },
      {
        agentId: "coder",
        name: "Coder Agent",
        description: "",
        sessionCount: 0,
        activeSessionCount: 0,
        sessionActivity: [],
      },
    ];
    server.defaultModel = { provider: "p1", modelId: "m-narrow" };
    server.projectModels = [
      {
        provider: "p1",
        modelId: "m-narrow",
        effective: KEYED,
        isDefault: true,
        thinking: {
          derived: ["low", "high"],
          levels: ["low", "high"],
          appliesAs: {
            none: "low",
            low: "low",
            medium: "high",
            high: "high",
            xhigh: "high",
            max: "high",
          },
        },
      },
    ];
    const resumed = server.addSession({
      sessionId: "sess-think-race",
      provider: "p1",
      modelId: "m-narrow",
      thinkingLevel: "low",
    });

    const modelGets = (): number =>
      server.requests.filter((r) => r.method === "GET" && r.path.endsWith("/models")).length;

    // Gate GET /models and PATCH /sessions/:id on demand so we can interleave overlays, approvals, and /clear.
    const baseFetch = globalThis.fetch;
    let holdModels = true;
    let holdPatch = false;
    const heldModels: Array<() => void> = [];
    const heldPatches: Array<() => void> = [];
    vi.stubGlobal("fetch", (async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(
        typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
      );
      const method = (init?.method ?? "GET").toUpperCase();
      if (method === "GET" && url.pathname.endsWith("/models") && holdModels) {
        await new Promise<void>((resolve) => heldModels.push(resolve));
      }
      if (method === "PATCH" && url.pathname.includes("/api/sessions/") && holdPatch) {
        await new Promise<void>((resolve) => heldPatches.push(resolve));
      }
      return baseFetch(input, init);
    }) as typeof fetch);

    // 1. Bare `/thinking` awaits delayed GET /models; opening Help (F1) before it resolves cancels the stale picker.
    const tui = launchTui({ resume: resumed.sessionId });
    await vi.waitFor(() => expect(tui.term.started).toBe(true));
    await vi.waitFor(() => expect(heldModels.length).toBe(1)); // initial refreshAgentContext fetch

    tui.term.pasteAndSubmit("/thinking");
    await vi.waitFor(() => expect(heldModels.length).toBe(2)); // openThinkingPicker fetch in flight
    const markHelp = tui.term.mark();
    tui.term.send("\x1bOP"); // F1 Help invalidates overlay token
    await vi.waitFor(() => expect(tui.term.outputSince(markHelp)).toContain("Keyboard shortcuts"));

    holdModels = false;
    while (heldModels.length > 0) heldModels.shift()!();
    await flushMicrotasks();
    expect(tui.term.outputSince(markHelp)).not.toContain("Thinking level");
    tui.term.send("\x1b"); // close Help
    tui.term.pasteAndSubmit("/exit");
    await tui.done;

    // 2. Resumed running session with delayed GET /models: approval arriving mid-fetch prevents stale Shift+Tab PATCH.
    holdModels = true;
    const approvalSession = server.addSession({
      sessionId: "sess-think-approval",
      provider: "p1",
      modelId: "m-narrow",
      thinkingLevel: "low",
      status: "running",
    });
    const approvalTui = launchTui({ resume: approvalSession.sessionId });
    await vi.waitFor(() =>
      expect(approvalTui.term.plainNormalized()).toContain(t.chatFollowingResumed()),
    );
    await vi.waitFor(() => expect(heldModels.length).toBe(1)); // refreshAgentContext fetch held

    approvalTui.term.send("\x1b[Z"); // Shift+Tab awaits GET /models
    await vi.waitFor(() => expect(heldModels.length).toBe(2));
    const call = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"pwd"}',
      toolCallId: "tc-th",
    });
    server.emitServerEvent(approvalSession.sessionId, { type: "approval_request", toolCall: call });
    await vi.waitFor(() =>
      expect(approvalTui.term.plainNormalized()).toContain("Run this command?"),
    );

    holdModels = false;
    while (heldModels.length > 0) heldModels.shift()!();
    await flushMicrotasks();
    expect(approvalSession.patches).toEqual([]);
    approvalTui.term.send("y");
    await vi.waitFor(() =>
      expect(server.requests.some((r) => r.path.includes("/approvals/"))).toBe(true),
    );
    approvalTui.term.pasteAndSubmit("/exit");
    await approvalTui.done;

    // 3. Rapid Shift+Tab serialization & generation guard across `/clear`.
    const queueSession = server.addSession({
      sessionId: "sess-think-queue",
      provider: "p1",
      modelId: "m-narrow",
      thinkingLevel: "low",
    });
    const getsBeforeQueue = modelGets();
    const queueTui = launchTui({ resume: queueSession.sessionId });
    await vi.waitFor(() =>
      expect(queueTui.term.plainNormalized()).toContain(t.resumedBanner(queueSession.sessionId, 0)),
    );
    await vi.waitFor(() => expect(modelGets()).toBeGreaterThan(getsBeforeQueue));

    holdPatch = true;
    const markSerialized = queueTui.term.mark();
    queueTui.term.send("\x1b[Z"); // low -> high (in flight)
    queueTui.term.send("\x1b[Z"); // queued behind first (high -> low)
    await vi.waitFor(() => expect(heldPatches.length).toBe(1));

    heldPatches.shift()!();
    await vi.waitFor(() => expect(heldPatches.length).toBe(1));
    heldPatches.shift()!();
    await vi.waitFor(() =>
      expect(queueTui.term.normalizedSince(markSerialized)).toContain(t.thinkingSet("low")),
    );
    expect(queueSession.patches).toEqual([{ thinkingLevel: "high" }, { thinkingLevel: "low" }]);

    // Queue two Shift+Tab presses, then switch Agent while the first PATCH is in flight:
    // the stale outcome and queued second Shift+Tab must both be dropped after generation changes.
    queueTui.term.send("\x1b[Z"); // low -> high (in flight)
    queueTui.term.send("\x1b[Z"); // queued; must be dropped after /agent bumps generation
    await vi.waitFor(() => expect(heldPatches.length).toBe(1));

    const markAgent = queueTui.term.mark();
    queueTui.term.pasteAndSubmit("/agent coder");
    await vi.waitFor(() =>
      expect(queueTui.term.normalizedSince(markAgent)).toContain("Switched to Agent coder"),
    );

    const getsBeforeRelease = modelGets();
    holdPatch = false;
    heldPatches.shift()!();
    await vi.waitFor(() => expect(modelGets()).toBeGreaterThan(getsBeforeRelease));
    await flushMicrotasks();

    expect(queueSession.patches).toEqual([
      { thinkingLevel: "high" },
      { thinkingLevel: "low" },
      { thinkingLevel: "high" },
    ]);
    expect(queueTui.term.normalizedSince(markAgent)).not.toContain(t.thinkingHeld("low"));
    expect(queueTui.term.normalizedSince(markAgent)).not.toContain(t.thinkingSet("high"));

    queueTui.term.pasteAndSubmit("/exit");
    await queueTui.done;
  });
});
