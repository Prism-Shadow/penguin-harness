/**
 * Scheduled screen-sync coalescing in `createScreenSync` (`chrome.ts`).
 *
 * Scenarios:
 * - Rapid streaming bursts while the transcript is active coalesce into one leading microtask
 *   and at most one trailing frame update per 16ms window, never debouncing indefinitely and
 *   never emitting a trailing duplicate once quiet.
 * - Idle transcripts, transitions to idle, pending approvals (enter and resolve), and
 *   interactive state changes (steering queue, local notices, activity override) flush
 *   immediately on a microtask without waiting for the 16ms frame window.
 * - Explicit `sync()`, `cancelPending()`, leaving, and screen disposal cancel or skip any
 *   pending microtask or trailing timer safely with zero duplicate updates.
 */
import type { AmspRecord, ToolCallPayload } from "@prismshadow/penguin-core";
import { getMessages } from "@prismshadow/penguin-server/cli";
import type { InteractiveSession } from "@prismshadow/penguin-cli-runtime/interactive/session";
import { Transcript } from "@prismshadow/penguin-cli-runtime/transcript";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createScreenSync } from "../src/chrome.js";
import type { PluginModeDescriptor } from "../src/commands.js";
import { getTuiCopy } from "../src/copy.js";
import type { LocalNotice } from "../src/projection.js";
import type { PenguinTuiScreen, ScreenActivity, ScreenState } from "../src/screen/types.js";

function makeSession(): InteractiveSession {
  return {
    agentId: "penguin",
    projectId: "proj-1",
    session: null,
    pending: null,
    projectDefault: { provider: "openai", modelId: "gpt-5" },
    models: undefined,
    composerModes: new Set<string>(),
    banner: { workspace: "/tmp/ws", connectionLabel: "remote" },
    client: { conn: { loopback: false, baseUrl: "https://example.invalid" } },
    modelLabel: () => "openai/gpt-5",
  } as unknown as InteractiveSession;
}

function partialText(delta: string, idx: number): AmspRecord {
  return {
    type: "model_msg",
    session_id: "sess-1",
    timestamp: new Date(1_700_000_000_000 + idx).toISOString(),
    payload: {
      type: "partial_text",
      role: "assistant",
      event_type: "delta",
      text: delta,
    },
  } as unknown as AmspRecord;
}

function createHarness() {
  const session = makeSession();
  const transcript = new Transcript({ sessionId: "sess-1" });
  const pluginModes: PluginModeDescriptor[] = [];
  let localNotices: readonly LocalNotice[] = [];
  let activityOverride: ScreenActivity | null = null;
  let leaving = false;
  const updates: ScreenState[] = [];
  let screen: PenguinTuiScreen | undefined = {
    update: (patch: ScreenState) => updates.push(patch),
    setCommands: () => {},
  } as unknown as PenguinTuiScreen;

  const controller = createScreenSync({
    version: "0.2.22",
    t: getMessages("en"),
    copy: getTuiCopy("en"),
    getScreen: () => screen,
    getSession: () => session,
    getTranscript: () => transcript,
    getLocalNotices: () => localNotices,
    getCachedModels: () => undefined,
    getPluginModes: () => pluginModes,
    getActivityOverride: () => activityOverride,
    isRemote: () => true,
    isLeaving: () => leaving,
  });

  controller.buildInitialState({ toolsExpanded: false });
  const unsub = transcript.subscribe(() => {
    controller.scheduleSync();
  });

  const lastAssistantText = (): string | undefined => {
    for (let i = updates.length - 1; i >= 0; i -= 1) {
      const items = updates[i]!.items;
      if (!items) continue;
      for (let j = items.length - 1; j >= 0; j -= 1) {
        const item = items[j]!;
        if (item.kind === "assistant") return item.text;
      }
    }
    return undefined;
  };

  return {
    transcript,
    controller,
    updates,
    lastAssistantText,
    setLocalNotices: (next: readonly LocalNotice[]) => {
      localNotices = next;
    },
    setActivityOverride: (next: ScreenActivity | null) => {
      activityOverride = next;
    },
    setLeaving: (next: boolean) => {
      leaving = next;
    },
    disposeScreen: () => {
      screen = undefined;
    },
    cleanup: () => {
      unsub();
      controller.cancelPending();
    },
  };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe("createScreenSync scheduleSync coalescing", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("coalesces a rapid active burst into one leading microtask and one 16ms trailing sync with no duplicate", async () => {
    vi.useFakeTimers();
    const h = createHarness();
    try {
      h.transcript.onTaskState({ type: "task_state", state: "running" });
      await flushMicrotasks();
      expect(h.updates).toHaveLength(1);

      // Leading edge for active streaming arrives after >= 16ms quiet gap.
      vi.advanceTimersByTime(20);
      h.transcript.handle(partialText("A", 1));
      await flushMicrotasks();
      expect(h.updates).toHaveLength(2);
      expect(h.lastAssistantText()).toBe("A");

      // Burst of rapid deltas inside one 16ms frame coalesces into a single trailing update.
      vi.advanceTimersByTime(2);
      h.transcript.handle(partialText("B", 2));
      vi.advanceTimersByTime(2);
      h.transcript.handle(partialText("C", 3));
      vi.advanceTimersByTime(2);
      h.transcript.handle(partialText("D", 4));
      await flushMicrotasks();
      expect(h.updates).toHaveLength(2);

      // Still inside the 16ms window (6 + 9 = 15ms elapsed since leading sync).
      vi.advanceTimersByTime(9);
      await flushMicrotasks();
      expect(h.updates).toHaveLength(2);

      // At 16ms elapsed, the single trailing sync fires with the latest combined text.
      vi.advanceTimersByTime(1);
      await flushMicrotasks();
      expect(h.updates).toHaveLength(3);
      expect(h.lastAssistantText()).toBe("ABCD");

      // No trailing duplicate once the stream goes quiet.
      vi.advanceTimersByTime(200);
      await flushMicrotasks();
      expect(h.updates).toHaveLength(3);
    } finally {
      h.cleanup();
    }
  });

  it("never debounces a continuous 1ms streaming burst indefinitely", async () => {
    vi.useFakeTimers();
    const h = createHarness();
    try {
      h.transcript.onTaskState({ type: "task_state", state: "running" });
      await flushMicrotasks();
      const baseCount = h.updates.length;

      vi.advanceTimersByTime(20);
      let expected = "";
      for (let i = 0; i < 100; i += 1) {
        const ch = String(i % 10);
        expected += ch;
        h.transcript.handle(partialText(ch, i));
        await flushMicrotasks();
        vi.advanceTimersByTime(1);
      }

      // Updates streamed continuously (~60fps) rather than debouncing to 0 or projecting 100 times.
      const duringBurst = h.updates.length - baseCount;
      expect(duringBurst).toBeGreaterThanOrEqual(6);
      expect(duringBurst).toBeLessThanOrEqual(10);

      // Final trailing frame flushes any remaining tail tokens, with zero duplicates afterward.
      vi.advanceTimersByTime(16);
      await flushMicrotasks();
      const settledCount = h.updates.length;
      expect(h.lastAssistantText()).toBe(expected);

      vi.advanceTimersByTime(100);
      await flushMicrotasks();
      expect(h.updates).toHaveLength(settledCount);
    } finally {
      h.cleanup();
    }
  });

  it("does not delay idle updates or active-to-idle transitions and leaves no trailing duplicate", async () => {
    vi.useFakeTimers();
    const h = createHarness();
    try {
      // Idle updates always flush on microtasks even 1ms apart.
      h.setLocalNotices([{ id: "n1", text: "first", tone: "info", afterIndex: 0 }]);
      h.controller.scheduleSync();
      await flushMicrotasks();
      expect(h.updates).toHaveLength(1);

      vi.advanceTimersByTime(1);
      h.setLocalNotices([{ id: "n2", text: "second", tone: "info", afterIndex: 0 }]);
      h.controller.scheduleSync();
      await flushMicrotasks();
      expect(h.updates).toHaveLength(2);

      // Enter running, stream a leading chunk + a throttled chunk, then transition to idle at +3ms.
      h.transcript.onTaskState({ type: "task_state", state: "running" });
      await flushMicrotasks();
      vi.advanceTimersByTime(20);
      h.transcript.handle(partialText("hello", 1));
      await flushMicrotasks();
      const countAtLeading = h.updates.length;

      vi.advanceTimersByTime(2);
      h.transcript.handle(partialText(" world", 2));
      await flushMicrotasks();
      expect(h.updates).toHaveLength(countAtLeading);

      vi.advanceTimersByTime(1);
      h.transcript.onTaskState({ type: "task_state", state: "idle" });
      await flushMicrotasks();
      expect(h.updates).toHaveLength(countAtLeading + 1);
      expect(h.updates.at(-1)?.activity?.status).toBe("idle");
      expect(h.lastAssistantText()).toBe("hello world");

      // The previously scheduled trailing timer was cancelled; no duplicate fires at +16ms.
      vi.advanceTimersByTime(100);
      await flushMicrotasks();
      expect(h.updates).toHaveLength(countAtLeading + 1);
    } finally {
      h.cleanup();
    }
  });

  it("does not delay approvals or interactive queue, notice, and activity changes during streaming", async () => {
    vi.useFakeTimers();
    const h = createHarness();
    try {
      h.transcript.onTaskState({ type: "task_state", state: "running" });
      await flushMicrotasks();
      vi.advanceTimersByTime(20);

      // Leading sync + throttled delta.
      h.transcript.handle(partialText("running ", 1));
      await flushMicrotasks();
      const countAfterLeading = h.updates.length;

      vi.advanceTimersByTime(2);
      h.transcript.handle(partialText("more", 2));
      await flushMicrotasks();
      expect(h.updates).toHaveLength(countAfterLeading);

      // Approval arrival flushes immediately on microtask (cancelling the trailing timer).
      const toolCallRecord = {
        type: "model_msg",
        session_id: "sess-1",
        timestamp: new Date(1_700_000_000_010).toISOString(),
        payload: {
          type: "tool_call",
          role: "assistant",
          tool_call_id: "call-1",
          name: "bash",
          arguments: '{"command":"ls"}',
        },
      } as unknown as AmspRecord<ToolCallPayload>;

      vi.advanceTimersByTime(1);
      h.transcript.onApprovalRequest({
        type: "approval_request",
        toolCall: toolCallRecord,
      });
      await flushMicrotasks();
      expect(h.updates).toHaveLength(countAfterLeading + 1);

      // Resolving approval also flushes immediately on microtask.
      vi.advanceTimersByTime(1);
      h.transcript.noteApprovalDecision(toolCallRecord, "allow");
      await flushMicrotasks();
      expect(h.updates).toHaveLength(countAfterLeading + 2);

      // Another throttled delta followed by steering queue update flushes immediately.
      vi.advanceTimersByTime(2);
      h.transcript.handle(partialText("!", 3));
      await flushMicrotasks();
      expect(h.updates).toHaveLength(countAfterLeading + 2);

      vi.advanceTimersByTime(1);
      h.transcript.onTaskState({
        type: "task_state",
        state: "running",
        pendingSteering: [{ id: "st-1", text: "steer now", images: 0, files: 0 }],
      });
      await flushMicrotasks();
      expect(h.updates).toHaveLength(countAfterLeading + 3);
      expect(h.updates.at(-1)?.queued).toHaveLength(1);

      // Local notice and activity override also flush immediately during an active frame.
      vi.advanceTimersByTime(1);
      h.setLocalNotices([{ id: "n-live", text: "notice", tone: "info", afterIndex: 0 }]);
      h.controller.scheduleSync();
      await flushMicrotasks();
      expect(h.updates).toHaveLength(countAfterLeading + 4);

      vi.advanceTimersByTime(1);
      h.setActivityOverride({ status: "connecting", label: "Reconnecting" });
      h.controller.scheduleSync();
      await flushMicrotasks();
      expect(h.updates).toHaveLength(countAfterLeading + 5);

      // No trailing duplicates left behind.
      vi.advanceTimersByTime(100);
      await flushMicrotasks();
      expect(h.updates).toHaveLength(countAfterLeading + 5);
    } finally {
      h.cleanup();
    }
  });

  it("keeps explicit sync() immediate and cancels any pending trailing sync without duplicates", async () => {
    vi.useFakeTimers();
    const h = createHarness();
    try {
      h.transcript.onTaskState({ type: "task_state", state: "running" });
      await flushMicrotasks();
      vi.advanceTimersByTime(20);

      h.transcript.handle(partialText("one", 1));
      await flushMicrotasks();
      const countAfterLeading = h.updates.length;

      vi.advanceTimersByTime(2);
      h.transcript.handle(partialText(" two", 2));
      await flushMicrotasks();
      expect(h.updates).toHaveLength(countAfterLeading);

      // Explicit sync() flushes synchronously right away and clears the pending trailing timer.
      h.controller.sync();
      expect(h.updates).toHaveLength(countAfterLeading + 1);
      expect(h.lastAssistantText()).toBe("one two");

      vi.advanceTimersByTime(100);
      await flushMicrotasks();
      expect(h.updates).toHaveLength(countAfterLeading + 1);
    } finally {
      h.cleanup();
    }
  });

  it("handles cancelPending, leaving, and screen disposal safely with no trailing writes", async () => {
    vi.useFakeTimers();

    // 1) cancelPending cancels both pending microtask and pending trailing timer.
    const h1 = createHarness();
    h1.transcript.onTaskState({ type: "task_state", state: "running" });
    h1.controller.cancelPending();
    await flushMicrotasks();
    expect(h1.updates).toHaveLength(0);

    h1.transcript.handle(partialText("lead", 1));
    await flushMicrotasks();
    expect(h1.updates).toHaveLength(1);
    vi.advanceTimersByTime(2);
    h1.transcript.handle(partialText(" tail", 2));
    h1.controller.cancelPending();
    vi.advanceTimersByTime(100);
    await flushMicrotasks();
    expect(h1.updates).toHaveLength(1);
    h1.cleanup();

    // 2) Leaving before trailing timer fires suppresses screen updates.
    const h2 = createHarness();
    h2.transcript.onTaskState({ type: "task_state", state: "running" });
    await flushMicrotasks();
    vi.advanceTimersByTime(20);
    h2.transcript.handle(partialText("lead", 1));
    await flushMicrotasks();
    const h2Count = h2.updates.length;
    vi.advanceTimersByTime(2);
    h2.transcript.handle(partialText(" tail", 2));
    h2.setLeaving(true);
    vi.advanceTimersByTime(100);
    await flushMicrotasks();
    expect(h2.updates).toHaveLength(h2Count);
    h2.cleanup();

    // 3) Screen disposal before trailing timer fires suppresses screen updates.
    const h3 = createHarness();
    h3.transcript.onTaskState({ type: "task_state", state: "running" });
    await flushMicrotasks();
    vi.advanceTimersByTime(20);
    h3.transcript.handle(partialText("lead", 1));
    await flushMicrotasks();
    const h3Count = h3.updates.length;
    vi.advanceTimersByTime(2);
    h3.transcript.handle(partialText(" tail", 2));
    h3.disposeScreen();
    vi.advanceTimersByTime(100);
    await flushMicrotasks();
    expect(h3.updates).toHaveLength(h3Count);
    h3.cleanup();
  });
});
