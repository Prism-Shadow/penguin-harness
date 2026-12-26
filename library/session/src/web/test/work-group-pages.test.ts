// @vitest-environment jsdom
/**
 * The public Session stream drives all three display modes, including live updates and history.
 * - Without a saved display mode, running work shows its latest step in a closed group.
 * - With Standard selected, running work opens the group and keeps each step closed, and its
 *   line says when the work waits for an answer.
 */
import { act, createElement as h } from "react";
import { MemoryRouter } from "react-router";
import {
  abortEvent,
  requestBegin,
  requestEnd,
  toolCall,
  userText,
  type AmspRecord,
} from "@prismshadow/amsp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ThemeProvider,
  FindRevealContext,
  LocaleProvider,
  approvalKey,
  createStreamModel,
  finalizeHistory,
  pushMessages,
  type ChatItem,
  type ToolCallItem,
  S,
} from "@prismshadow/penguin-web/internal";
import { SessionWorkGroup } from "@prismshadow/penguin-library-session/web/chat/work-group";
import {
  MessageStream,
  type StreamRenderContext,
} from "@prismshadow/penguin-library-session/web/chat/message-stream";
import { WayToEndContext } from "@prismshadow/penguin-library-session/web/chat/way-to-end";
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

  /** What the line says from here on, each change once: its title, and "turns" while its mark does. */
  function sayings() {
    const said: string[] = [];
    const read = () => {
      if (!header()) return;
      const title = header().querySelector("[data-slot=trace-title]")?.textContent;
      const now = `${title}${header().querySelector(".animate-spin") ? ", turns" : ""}`;
      if (said.at(-1) !== now) said.push(now);
    };
    read();
    const all = { attributes: true, childList: true, characterData: true, subtree: true };
    new MutationObserver(read).observe(document.body, all);
    return said;
  }

  it("goes on saying that it waits when one answer is followed by the next question", async () => {
    mode("standard");
    const asked = [call(1), call(2)].map((item) => ({
      ...item,
      output: "",
      outputComplete: false,
    }));
    const [first, second] = asked as [ToolCallItem, ToolCallItem];
    const asks = (calls: ToolCallItem[]) => ({ ...context, pendingApprovals: waitingOn(calls) });
    const view = await mount(group([first], asks([first])));
    const said = sayings();
    // Answered, and the next step asks a moment later.
    await view.rerender(group([first, second], asks([])));
    await view.rerender(group([first, second], asks([second])));
    expect(said).toEqual([S.chat.runWaiting]);
    // Answered, and nothing asks: it runs.
    await view.rerender(group([first, second], asks([])));
    await waitForMotion(() => said.length > 1);
    expect(said).toEqual([S.chat.runWaiting, `${S.chat.workRunning}, turns`]);
  });

  it("keeps the step that asked in the compact line until the next one asks or the run goes on", async () => {
    mode("compact");
    const spawned = (id: number): ToolCallItem => ({
      ...call(id),
      name: "run_subagent",
      argumentsText: JSON.stringify({ description: `Subagent ${id}` }),
      subagentSessionId: `child-${id}`,
      output: "",
      outputComplete: false,
    });
    const steps = [spawned(1), spawned(2)];
    const approval = waitingOn([call(1)])
      .values()
      .next().value!;
    const asks = (...ids: number[]) => ({
      ...context,
      pendingApprovals: new Map(ids.map((id) => [approvalKey([`child-${id}`], "deep"), approval])),
    });
    /** What the line says and whether its mark turns, each change once. */
    const said: string[] = [];
    const read = () => {
      if (!header()) return;
      const who = /Subagent \d/.exec(header().textContent ?? "")?.[0];
      const now = `${who}${header().querySelector(".animate-spin") ? ", turns" : ""}`;
      if (said.at(-1) !== now) said.push(now);
    };
    const view = await mount(group(steps, asks(1)));
    read();
    const all = { attributes: true, childList: true, characterData: true, subtree: true };
    new MutationObserver(read).observe(document.body, all);
    // Answered, and the first asks again a moment later.
    await view.rerender(group(steps, asks()));
    await view.rerender(group(steps, asks(1)));
    expect(said).toEqual(["Subagent 1"]);
    // Answered, and the second asks.
    await view.rerender(group(steps, asks()));
    await view.rerender(group(steps, asks(2)));
    expect(said).toEqual(["Subagent 1", "Subagent 2"]);
    // Answered, and nothing asks: it runs.
    await view.rerender(group(steps, asks()));
    await waitForMotion(() => said.length > 2);
    expect(said).toEqual(["Subagent 1", "Subagent 2", "Subagent 2, turns"]);
  });

  it("goes from waiting to stopped without running in between", async () => {
    mode("standard");
    const asked = { ...call(2), output: "", outputComplete: false };
    const view = await mount(
      group([call(1), asked], { ...context, pendingApprovals: waitingOn([asked]) }),
    );
    const said = sayings();
    await view.rerender(
      group([call(1), { ...asked, workOutcome: { state: "stopped" } }], {
        ...context,
        taskRunning: false,
      }),
    );
    await waitForMotion(() => said.length > 1);
    expect(said).toEqual([S.chat.runWaiting, S.chat.workStopped]);
  });

  it.each([
    [abortEvent("user_abort"), "workStopped"],
    [requestEnd("fatal"), "workFailed"],
  ] as const)(
    "names how a run was cut short with the line that ends it, not when it is idle",
    async (end, how) => {
      mode("standard");
      const model = createStreamModel();
      let version = 0;
      const stream = (ctx: StreamRenderContext, ...records: AmspRecord[]) => {
        pushMessages(model, records);
        version += 1;
        const page = h(MessageStream, { items: model.items, version, ctx });
        return h(LocaleProvider, null, h(ThemeProvider, null, h(MemoryRouter, null, page)));
      };
      const { name, argumentsText, toolCallId } = call(1);
      const asked = toolCall({ name, arguments: argumentsText, toolCallId });
      const waits = { ...context, pendingApprovals: waitingOn([call(1)]) };
      const begun = [userText("go"), requestBegin(), asked, requestEnd("completed")];
      const view = await mount(stream(waits, ...begun));
      const said = sayings();
      await view.rerender(stream(context, end));
      await waitForMotion(() => said.length > 1);
      expect(said).toEqual([S.chat.runWaiting, S.chat[how]]);
      // Closes the Task, as the idle does.
      finalizeHistory(model);
      await view.rerender(stream({ ...context, taskRunning: false }));
      expect(said).toEqual([S.chat.runWaiting, S.chat[how]]);
    },
  );

  it("shows the subagent that asks in the compact line, not the one that runs after it", async () => {
    mode("compact");
    const spawned = (id: number): ToolCallItem => ({
      ...call(id),
      name: "run_subagent",
      argumentsText: JSON.stringify({ description: `Subagent ${id}` }),
      subagentSessionId: `child-${id}`,
      output: "",
      outputComplete: false,
    });
    const approval = waitingOn([call(1)])
      .values()
      .next().value!;
    const pendingApprovals = new Map([[approvalKey(["child-1"], "deep"), approval]]);
    await mount(group([spawned(1), spawned(2)], { ...context, pendingApprovals }));
    expect(header().textContent).toContain("Subagent 1");
    expect(header().querySelector(".animate-spin")).toBeNull();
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

  it("shows the latest tool in a closed group by default", async () => {
    await mount(group([think(1, "First decision"), call(2)]));
    expect(header().getAttribute("aria-expanded")).toBe("false");
    expect(header().textContent).toContain("Details for command 2");
    expect(rows()).toHaveLength(0);
    await click(header());
    expect(rows()).toHaveLength(2);
  });

  it("opens running groups with closed tool rows when Standard is saved", async () => {
    mode("standard");
    const view = await mount(group([think(1, "First decision"), call(2)]));
    expect(header().getAttribute("aria-expanded")).toBe("true");
    expect(rows()).toHaveLength(2);
    expect(count()).toBe(S.chat.workGroupSteps(1));
    expect(view.container.textContent).not.toContain("First decision");
    expect(view.container.textContent).not.toContain("Output 2");
    expect(view.container.textContent).toContain("Details for command 2");
    await click(stepToggle());
    expect(view.container.textContent).toContain("First decision");
    await view.rerender(
      group([think(1, "First decision"), call(2)], { ...context, taskRunning: false }),
    );
    // It settles and folds once the page is idle again (activity-card.tsx), not in that frame.
    await waitForMotion(() => header().getAttribute("aria-expanded") === "false");
    expect(header().getAttribute("aria-expanded")).toBe("false");
  });

  describe("a card closed by hand", () => {
    const body = () => document.querySelector("[data-slot=body]");
    const host: { getAnimations?: unknown } = Element.prototype;
    let style: HTMLStyleElement;
    let end = () => {};
    /** The body as it was at each landing of the view. */
    let landings: (Element | null)[];
    // What jsdom lacks: a body with a height, and a closing that ends when the test says so.
    beforeEach(() => {
      mode("standard");
      landings = [];
      style = document.head.appendChild(document.createElement("style"));
      style.textContent = "[data-slot=body] { transition-duration: 0.2s }";
      const finished = new Promise<void>((resolve) => (end = resolve));
      host.getAnimations = () => [{ finished, pending: false }];
      vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(400);
      vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(
        () => void landings.push(body()),
      );
    });
    afterEach(() => {
      style.remove();
      delete host.getAnimations;
      vi.restoreAllMocks();
    });

    it("is brought back into view once its body has gone, however long that takes", async () => {
      await mount(group([think(1, "First decision"), call(2)]));
      await click(header());
      await waitForMotion(() => body()!.hasAttribute("data-ending-style"));
      // A slow computer: the closing is far from its end when its usual time has passed.
      await act(() => new Promise((resolve) => setTimeout(resolve, 400)));
      expect(body()).not.toBeNull();
      expect(landings).toEqual([]);
      end();
      await waitForMotion(() => landings.length > 0);
      expect(landings).toEqual([null]);
    });

    it("leaves the view alone when a subagent's question opens it again and the answer folds it", async () => {
      const spawned = { ...call(2), name: "run_subagent", subagentSessionId: "child" };
      const items = [think(1, "First decision"), spawned];
      const asked = new Map([
        [approvalKey(["child"], "deep"), waitingOn([spawned]).values().next().value!],
      ]);
      const view = await mount(group(items));
      await click(header());
      await waitForMotion(() => body()!.hasAttribute("data-ending-style"));
      await view.rerender(group(items, { ...context, pendingApprovals: asked }));
      expect(header().getAttribute("aria-expanded")).toBe("true");
      await view.rerender(group(items));
      end();
      await waitForMotion(() => body() === null);
      expect(landings).toEqual([]);
    });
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

  it("follows the active public thinking label and then the tool caption while preserving row disclosures", async () => {
    mode("compact");
    const first = { ...think(1, "First decision"), streaming: true } as ChatItem;
    const tool = call(2);
    tool.outputComplete = false;
    tool.argumentsText = JSON.stringify({
      cmd: "private command payload",
      description: "确认 QQ 窗口已在前台",
    });
    const view = await mount(group([first]));
    expect(header().textContent).toContain(S.chat.thinking);
    expect(count()).toBeUndefined();
    expect(header().querySelector("[data-step-summary]")?.hasAttribute("data-reveal")).toBe(false);
    expect(header().textContent).not.toContain("First decision");
    await view.rerender(group([think(1, "First decision"), tool, call(3)]));
    expect(count()).toBe(S.chat.workGroupSteps(2));
    expect(header().textContent).toContain("确认 QQ 窗口已在前台");
    expect(header().textContent).not.toContain("private command payload");
    expect(header().textContent).not.toContain("Details for command 3");
    const caption = header().querySelector("[data-step-summary]");
    expect(caption?.hasAttribute("data-reveal")).toBe(true);
    const metrics = header().querySelector("[data-step-metrics]");
    tool.output = "One more output chunk";
    await view.rerender(group([think(1, "First decision"), tool, call(3)]));
    expect(header().querySelector("[data-step-summary]")).toBe(caption);
    expect(header().querySelector("[data-step-metrics]")).toBe(metrics);
    expect(rows()).toHaveLength(0);
    await click(header());
    await click(stepToggle());
    expect(view.container.textContent).toContain("First decision");
    tool.outputComplete = true;
    await view.rerender(group([think(1, "First decision"), tool, call(3)]));
    expect(header().textContent).toContain("Details for command 3");
    expect(view.container.textContent).toContain("First decision");
    expect(header().querySelector("button, input")).toBeNull();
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

  it.each(["done", "failed", "stopped"] as const)(
    "keeps the tool count and elapsed time after a %s outcome and reload",
    async (state) => {
      mode("compact");
      const last = call(2);
      last.callStartedAtMs = 100;
      last.durationMs = 2300;
      last.workOutcome = { state };
      const finished = () =>
        group([think(1, "First decision"), last], { ...context, taskRunning: false });
      const view = await mount(group([think(1, "First decision"), call(2)]));
      expect(header().textContent).toContain("Details for command 2");
      await view.rerender(finished());
      // The line settles once the page is idle again (activity-card.tsx), not in that frame.
      await waitForMotion(() => header().hasAttribute("data-step-terminal"));
      const label =
        state === "done"
          ? S.chat.workDone
          : state === "failed"
            ? S.chat.workFailed
            : S.chat.workStopped;
      expect(header().textContent).toContain(label);
      expect(header().getAttribute("data-state")).toBe(state === "failed" ? "error" : "done");
      expect(count()).toBe(S.chat.workGroupSteps(1));
      expect(shownText(header().querySelector("[data-step-elapsed]")!)).toBe("2.3s");
      await click(header());
      expect(rows()).toHaveLength(2);
      await unmountAll();
      await mount(finished());
      expect(header().textContent).toContain(label);
      expect(rows()).toHaveLength(0);
    },
  );

  it.each(["read_file", "edit_file", "write_file"])(
    "summarizes the description and path of a streaming %s in its compact header",
    async (name) => {
      mode("compact");
      const item = call(10);
      const path = "资料/会议/每周 计划/项目  记录.md";
      item.name = name;
      item.argumentsText = '{"description":"核对会议记录","file_path":"资';
      item.callStreaming = true;
      const view = await mount(group([item]));
      expect(header().textContent).toContain("核对会议记录");
      expect(header().textContent).not.toContain("资");
      item.argumentsText = JSON.stringify({ description: "核对会议记录", file_path: path });
      await view.rerender(group([item]));
      const details = () => header().querySelectorAll('[data-slot="trace-target"]');
      expect(details()).toHaveLength(2);
      // The path is whole in the row (the kit's target cuts it in the middle, keeping the file
      // name, when the row is too narrow), in the code face.
      expect(header().textContent).toContain(path);
      expect(details()[1]!.classList.contains("font-mono")).toBe(true);
      item.argumentsText = JSON.stringify({ description: path, file_path: path });
      await view.rerender(group([item]));
      expect(details()).toHaveLength(1);
      expect(details()[0]!.classList.contains("font-mono")).toBe(true);
      expect(rows()).toHaveLength(0);
    },
  );

  it("asks about a step under the group, which stays folded and does not list it as well", async () => {
    mode("compact");
    const item = call(1);
    const pendingApprovals = waitingOn([item]);
    const onApprove = vi.fn(async () => {});
    const ctx = { ...context, pendingApprovals, onApprove };
    const view = await mount(group([think(0, "Plan"), item], ctx));
    expect(header().getAttribute("aria-expanded")).toBe("false");
    expect(hasButton(S.chat.approve)).toBe(true);
    expect(hasButton(S.chat.deny)).toBe(true);
    expect(button(S.chat.approve).closest("[data-slot=activity-card]")).toBeNull();
    // Its line says that it waits, not once more for what.
    expect(header().textContent).toContain(S.chat.runWaiting);
    expect(header().textContent).not.toContain("Details for command 1");
    await click(header());
    expect(rows()).toHaveLength(1);
    expect(hasButton(S.chat.approve)).toBe(true);
    await view.rerender(group([think(0, "Plan"), item, think(2, "Still waiting")], ctx));
    expect(rows()).toHaveLength(2);
    await click(button(S.chat.approve));
    expect(onApprove).toHaveBeenCalledWith(item.toolCallId, "allow", [], `question ${item.id}`);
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
  it("lists each tool row of an opened compact group with the description and path Standard shows", async () => {
    mode("standard");
    const file = call(3);
    file.name = "read_file";
    file.argumentsText = JSON.stringify({ file_path: "notes/weekly/plan.md" });
    const items = [think(1, "First decision"), call(2), file];
    const settled = { ...context, taskRunning: false };
    const rowHeads = () =>
      rows().map((row) => row.querySelector("button[aria-expanded]")?.textContent);
    await mount(group(items, settled));
    await click(header());
    const standard = rowHeads();
    expect(standard.join(" ")).toContain("Details for command 2");
    expect(standard.join(" ")).toContain("notes/weekly/plan.md");
    await unmountAll();
    mode("compact");
    await mount(group(items, settled));
    await click(header());
    expect(rowHeads()).toEqual(standard);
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

    describe("as it opens", () => {
      /** Steps of 28 px in a window of 300, the first of them at `top`. */
      const stand = (top: () => number) =>
        vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
          this: Element,
        ) {
          const n = rows().indexOf(this as HTMLElement);
          return { top: top() + 28 * n, bottom: top() + 28 * n + 20 } as DOMRect;
        });
      const opening = "--duration-spring-spatial-default";
      beforeEach(() => {
        vi.stubGlobal("innerHeight", 300);
        document.documentElement.style.setProperty(opening, "60s");
      });
      afterEach(() => {
        vi.restoreAllMocks();
        document.documentElement.style.removeProperty(opening);
      });

      it("draws the steps a transcript goes past on the way to its end", async () => {
        // The reader stands 40 px above the end, near enough for the transcript to follow it.
        let toEnd = 40;
        stand(() => 0);
        await mount(h(WayToEndContext.Provider, { value: () => toEnd }, group(steps, settled)));
        await click(header());
        expect(drawn()).toBeLessThan(20);
        toEnd += 2000;
        await frame();
        expect(drawn()).toBe(34);
      });

      it.each([250, 60])(
        "draws the steps that come up through %i px of free space above the run",
        async (free) => {
          // A conversation shorter than its view, which goes nowhere: the run's line travels up.
          let top = free;
          stand(() => top);
          await mount(group(steps, settled));
          await click(header());
          for (; top >= 0; top -= 30) {
            await frame();
            const seen = rows().slice(0, Math.floor((300 - top) / 28));
            expect(seen.filter((row) => row.childElementCount === 0)).toEqual([]);
          }
          expect(drawn()).toBeLessThan(20);
        },
      );
    });

    it("draws every step at once for a search, and keeps them after it", async () => {
      const view = await mount(group(steps, settled));
      await click(header());
      expect(drawn()).toBeLessThan(34);
      await view.rerender(group(steps, settled, true));
      expect(drawn()).toBe(34);
      await view.rerender(group(steps, settled));
      expect(drawn()).toBe(34);
    });

    it("draws a step that waits for an answer at once, wherever it stands", async () => {
      const view = await mount(group(steps, settled));
      await click(header());
      expect(rows().at(-1)!.childElementCount).toBe(0);
      const last = { ...call(34), output: "", outputComplete: false };
      const ctx = { ...settled, pendingApprovals: waitingOn([last]) };
      await view.rerender(group([...steps.slice(0, -1), last], ctx));
      expect(drawn()).toBeLessThan(34);
      expect(hasButton(S.chat.approve)).toBe(true);
    });
  });
});
