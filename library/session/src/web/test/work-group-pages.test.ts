// @vitest-environment jsdom
/**
 * The public Session stream drives all three display modes, including live updates and history.
 */
import { act, createElement as h } from "react";
import { toolCall } from "@prismshadow/amsp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ThemeProvider,
  FindRevealContext,
  approvalKey,
  type ChatItem,
  type ToolCallItem,
  S,
} from "@prismshadow/penguin-web/internal";
import { SessionWorkGroup } from "@prismshadow/penguin-library-session/web/chat/work-group";
import { type StreamRenderContext } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";
import {
  button,
  click,
  hasButton,
  mount,
  unmountAll,
  waitForMotion,
} from "@prismshadow/penguin-web/test-helpers/dom";

const context: StreamRenderContext = {
  origin: [],
  pendingApprovals: new Map(),
  onApprove: async () => {},
  taskRunning: true,
};
const think = (id: number, thinking: string): ChatItem => ({
  kind: "thinking",
  id,
  thinking,
  streaming: false,
});
const call = (id: number): ToolCallItem => ({
  kind: "tool_call",
  id,
  toolCallId: `step-${id}`,
  name: "exec_command",
  argumentsText: JSON.stringify({ cmd: `echo ${id}`, description: `Details for command ${id}` }),
  callStreaming: false,
  callComplete: true,
  output: `Output ${id}`,
  outputStreaming: false,
  outputComplete: true,
});
/** The pending approvals of these calls, as the session's approval map holds them. */
const waitingOn = (calls: ToolCallItem[]) =>
  new Map(
    calls.map((item) => [
      approvalKey([], item.toolCallId),
      {
        id: `question ${item.id}`,
        toolCall: toolCall({
          toolCallId: item.toolCallId,
          name: item.name,
          arguments: item.argumentsText,
        }),
      },
    ]),
  );
const group = (items: ChatItem[], ctx = context, find = false) =>
  h(
    ThemeProvider,
    null,
    h(
      FindRevealContext.Provider,
      { value: find },
      h(SessionWorkGroup, { items, ctx, isLast: true }),
    ),
  );
const count = () => header().querySelector("[data-step-count]")?.textContent;
/** What a sighted reader sees of an element: its text without the visually hidden words. */
function shownText(element: Element): string {
  const copy = element.cloneNode(true) as Element;
  for (const hidden of copy.querySelectorAll(".sr-only")) hidden.remove();
  return copy.textContent ?? "";
}

beforeEach(() => {
  stubLocalStorage(memoryStorage());
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
});
afterEach(unmountAll);
const header = () => document.querySelector<HTMLButtonElement>("button[data-group-header]")!;
const rows = () => Array.from(document.querySelectorAll("[data-slot='rows'] > [data-depth]"));
const stepToggle = () => rows()[0]!.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
function mode(value: "compact" | "expanded" | "standard") {
  stubLocalStorage(memoryStorage({ "penguin.activityDisplayMode": value }));
}

describe("work display modes", () => {
  it("counts a running tool before its first output but pauses the group during approval", async () => {
    const now = Date.now();
    const previous = { ...call(1), callStartedAtMs: now - 90_000, durationMs: 400 };
    const active = { ...call(2), callStartedAtMs: now - 86_000, output: "", outputComplete: false };
    const elapsed = () => shownText(header().querySelector("[data-step-elapsed]")!);
    const view = await mount(group([previous, active]));
    expect(elapsed()).toMatch(/^1m\d+s$/);
    await view.rerender(
      group([previous, active], { ...context, pendingApprovals: waitingOn([active]) }),
    );
    expect(elapsed()).toBe("400ms");
  });

  it("says that it waits, and holds still, while a step or its subagent asks for an approval", async () => {
    mode("standard");
    const asked = { ...call(2), callStartedAtMs: Date.now(), output: "", outputComplete: false };
    const line = () => header().querySelector("[data-slot=trace-line]")!;
    const title = () => header().querySelector("[data-slot=trace-title]")!.textContent;
    const view = await mount(group([call(1), asked]));
    expect(title()).toBe(S.chat.workRunning);
    expect(line().getAttribute("data-status")).toBe("running");

    await view.rerender(
      group([call(1), asked], { ...context, pendingApprovals: waitingOn([asked]) }),
    );
    expect(title()).toBe(S.chat.runWaiting);
    expect(header().getAttribute("data-state")).toBe("waiting");
    expect(line().hasAttribute("data-status")).toBe(false);
    expect(document.querySelector(".animate-spin")).toBeNull();

    const spawned = { ...asked, name: "run_subagent", subagentSessionId: "child" };
    const below = new Map([
      [approvalKey(["child", "grandchild"], "deep"), waitingOn([asked]).values().next().value!],
    ]);
    await view.rerender(group([call(1), spawned], { ...context, pendingApprovals: below }));
    expect(title()).toBe(S.chat.runWaiting);
    expect(document.querySelector(".animate-spin")).toBeNull();
    // Another conversation's approval, or none, leaves it running.
    await view.rerender(group([call(1), spawned]));
    await waitForMotion(() => title() !== S.chat.runWaiting);
    expect(title()).toBe(S.chat.workRunning);
    expect(document.querySelector(".animate-spin")).not.toBeNull();
  });

  it("keeps an incomplete history record from restarting the group clock on a new turn", async () => {
    const now = Date.now();
    const previous = { ...call(1), callStartedAtMs: now - 90_000, durationMs: 400 };
    const interrupted = {
      ...call(2),
      callStartedAtMs: now - 86_000,
      output: "",
      outputComplete: false,
    };
    const elapsed = () => shownText(header().querySelector("[data-step-elapsed]")!);
    const items = [previous, interrupted];
    const view = await mount(
      h(ThemeProvider, null, h(SessionWorkGroup, { items, ctx: context, isLast: false })),
    );
    expect(elapsed()).toBe("400ms");
    await view.rerender(group(items, { ...context, taskRunning: false }));
    expect(elapsed()).toBe("400ms");
    await view.rerender(group([previous, { ...interrupted, workOutcome: { state: "stopped" } }]));
    expect(elapsed()).toBe("400ms");
  });

  it("expands existing work and keeps a manually folded step closed as other output arrives", async () => {
    mode("expanded");
    const first = think(1, "First decision");
    const tool = call(2);
    const view = await mount(group([first, tool], { ...context, taskRunning: false }));
    expect(view.container.textContent).toContain("First decision");
    expect(view.container.textContent).toContain("Output 2");
    await click(stepToggle());
    tool.output = "New output";
    await view.rerender(group([first, tool, think(3, "Next decision")]));
    expect(view.container.textContent).not.toContain("First decision");
    expect(view.container.textContent).toContain("New output");
    expect(view.container.textContent).toContain("Next decision");
  });

  it("reveals every loaded detail for find and restores the original folds", async () => {
    mode("compact");
    const items = [think(1, "First decision"), call(2)];
    const view = await mount(group(items));
    await view.rerender(group(items, context, true));
    expect(view.container.textContent).toContain("First decision");
    expect(view.container.textContent).toContain("Output 2");
    await view.rerender(group(items));
    expect(rows()).toHaveLength(0);
    expect(count()).toBe(S.chat.workGroupSteps(1));
    await click(header());
    expect(stepToggle().getAttribute("aria-expanded")).toBe("false");
  });

  it("exposes outstanding parallel approvals and an active retry without duplicating any action", async () => {
    mode("compact");
    const calls = [call(1), call(2)];
    const pendingApprovals = waitingOn(calls);
    const onApprove = vi.fn(async () => {});
    const onRetryNow = vi.fn();
    const ctx = { ...context, pendingApprovals, onApprove, onRetryNow, onGiveUp: vi.fn() };
    const items: ChatItem[] = [
      ...calls,
      {
        kind: "reconnect",
        id: 3,
        status: "retryable",
        attempt: 1,
        retrying: false,
        plannedDelayMs: 30_000,
        arrivedAtMs: Date.now(),
      },
      think(4, "Another tool is preparing"),
    ];
    const view = await mount(group(items, ctx));
    await click(header());
    expect(rows()).toHaveLength(1);
    expect(document.querySelectorAll("[data-decision=allow]")).toHaveLength(2);
    for (let i = 0; i < calls.length; i++) {
      const item = calls[i]!;
      await click(button(S.chat.approve));
      expect(onApprove).toHaveBeenLastCalledWith(
        item.toolCallId,
        "allow",
        [],
        `question ${item.id}`,
      );
      pendingApprovals.delete(approvalKey([], item.toolCallId));
      await view.rerender(group(items, ctx));
    }
    // Answered, each is a step like any other.
    expect(rows()).toHaveLength(3);
    await click(button(S.chat.requestRetry.retryNow));
    expect(onRetryNow).toHaveBeenCalledOnce();
    // A retry that is all there is says it alone.
    await unmountAll();
    await mount(group([items[2]!], ctx));
    expect(header()).toBeNull();
    expect(hasButton(S.chat.requestRetry.retryNow)).toBe(true);
  });

  describe("a long run", { timeout: 60_000 }, () => {
    const settled = { ...context, taskRunning: false };
    const steps = Array.from({ length: 34 }, (_, i) => call(i + 1));
    const drawn = () => rows().filter((row) => row.childElementCount > 0).length;
    let frames: FrameRequestCallback[] = [];
    /** One frame of the browser. */
    const frame = () =>
      act(async () => {
        const due = frames;
        frames = [];
        for (const run of due) run(0);
      });
    beforeEach(() => {
      frames = [];
      vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => frames.push(run));
    });
    afterEach(async () => {
      await unmountAll();
      await frame();
      vi.unstubAllGlobals();
    });

    it("opens with the steps that have room in the window, and draws the others after it", async () => {
      await mount(group(steps, settled));
      await click(header());
      const first = drawn();
      // jsdom's window is 768 px high: every step has its line, those in it their words.
      expect(rows()).toHaveLength(34);
      expect(first).toBe(Math.ceil(768 / 28) + 2);
      await frame();
      expect(drawn()).toBeGreaterThan(first);
      expect(drawn()).toBeLessThan(first + 5);
      for (let i = 0; i < 20; i++) await frame();
      expect(drawn()).toBe(34);
      expect(rows().at(-1)!.textContent).toContain("Details for command 34");
    });
  });
});
