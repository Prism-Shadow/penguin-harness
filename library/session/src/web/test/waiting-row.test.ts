// @vitest-environment jsdom
/**
 * The row under a message the model has not answered yet (waiting-row.tsx), in the transcript.
 *
 * - Given a message was sent and the model is silent, a row stands under it at once; it names no
 *   time at first, and after a few seconds says how long ago the message was sent.
 * - Given the first of the answer arrives, the row is gone in the same update, whether the answer
 *   opens with a thought, a tool or its words.
 * - Given the answer is still lower than the row was, the transcript keeps the height it had with
 *   the row, and lets go of it once the answer is taller, or the window gets another width.
 * - Given a failed or stopped run is retried, the row stands under the line it ended on, from the
 *   retry on, and that line no longer says what to do about it.
 * - Given a conversation opened in the middle of a long wait, the row says the whole wait.
 * - Given a compaction or a change of model after a finished reply, no such row: nothing is owed.
 *   After a compaction in the middle of a run the answer still is.
 * - Given the run is over, still prepares (connects its tools, compacts), or works on a tool while
 *   a steer waits, no such row: what is on screen says so already.
 */
import { act, createElement, useLayoutEffect, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { MessageStream } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import type { StreamRenderContext } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import {
  AnswerRoom,
  awaitedAnswer,
} from "@prismshadow/penguin-library-session/web/chat/waiting-row";
import { type ChatItem, LocaleProvider, S, ThemeProvider } from "@prismshadow/penguin-web/internal";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

const NOW = Date.parse("2026-12-22T08:30:00.000Z");

const ctx = (taskRunning: boolean): StreamRenderContext => ({
  pendingApprovals: new Map(),
  onApprove: async () => {},
  origin: [],
  taskRunning,
});

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  stubLocalStorage(memoryStorage({ "penguin.lang": "en" }));
});

afterEach(async () => {
  await unmountAll();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function stream(items: ChatItem[], version: number, running = true) {
  return createElement(
    LocaleProvider,
    null,
    createElement(
      ThemeProvider,
      null,
      createElement(
        MemoryRouter,
        { initialEntries: ["/chat/s-1"] },
        createElement(MessageStream, {
          items,
          version,
          ctx: ctx(running),
          onAddExcerpt: () => {},
        }),
      ),
    ),
  );
}

const row = () => document.querySelector<HTMLElement>('[data-slot="waiting-row"]');
const after = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));

const asked = (atMs = NOW): ChatItem => ({ kind: "user_text", id: 1, text: "Fix it.", atMs });
const tool = (done: boolean): ChatItem => ({
  kind: "tool_call",
  id: 2,
  toolCallId: "t-1",
  name: "exec_command",
  argumentsText: "{}",
  callStreaming: false,
  callComplete: true,
  output: "",
  outputStreaming: false,
  outputComplete: done,
});
const openings: [string, ChatItem][] = [
  ["a thought", { kind: "thinking", id: 2, thinking: "Let me see", streaming: true }],
  ["a tool", tool(false)],
  ["its words", { kind: "assistant_text", id: 2, text: "Done", streaming: true }],
];

describe("while the model is silent", () => {
  it("something stands under the message at once, and says how long it has been after a while", async () => {
    await mount(stream([asked()], 1));
    expect(row()?.textContent).toBe(S.chat.awaitingAnswer);
    await after(4_000);
    expect(row()?.textContent).toBe(S.chat.awaitingAnswer);
    await after(8_000);
    expect(row()?.textContent).toMatch(new RegExp(`^${S.chat.awaitingAnswer}.*12`));
  });

  it("says the whole wait in a conversation opened in the middle of it", async () => {
    await mount(stream([asked(NOW - 40_000)], 1));
    expect(row()?.textContent).toContain("40");
  });

  it.each<[string, ChatItem]>([
    ["failed", { kind: "llm_error", id: 2, errorCode: "auth", errorMessage: "401" }],
    ["was stopped", { kind: "abort", id: 2, errorCode: "user_abort" }],
  ])("stands under a run that %s, once it is sent again", async (_, end) => {
    const stats = { kind: "task_stats", id: 3 } as ChatItem;
    const view = await mount(stream([asked(NOW - 60_000), end, stats], 1));
    expect(row()).toBeNull();
    const again = { ...end, sentAgainAtMs: NOW } as ChatItem;
    await view.rerender(stream([asked(NOW - 60_000), again, stats], 2));
    expect(row()?.textContent).toBe(S.chat.awaitingAnswer);
    expect(document.body.textContent).not.toContain(S.chat.failure.todo.key);
    expect(document.body.textContent?.includes(S.chat.failure.sentAgain)).toBe(
      end.kind === "llm_error",
    );
    await after(8_000);
    expect(row()?.textContent).toMatch(/8/);
  });

  it.each(openings)("leaves in the update that brings %s", async (_, first) => {
    const view = await mount(stream([asked()], 1));
    expect(row()).not.toBeNull();
    await view.rerender(stream([asked(), first], 2));
    expect(row()).toBeNull();
  });
});

describe("the row's room", () => {
  const observers = new Set<{ el: Element; tell: ResizeObserverCallback }>();
  /** The browser lays the column out: tells who asks or watches it how large its content is. */
  const layOut = (height: number, width = 720) =>
    act(async () => {
      stands(height);
      for (const { el, tell } of [...observers])
        if (el === column()) {
          const size = { blockSize: column().getBoundingClientRect().height, inlineSize: width };
          tell([{ target: el, borderBoxSize: [size] }] as never, null as never);
        }
    });
  /** How tall the column's content is, before the browser has told any observer. */
  const stands = (height: number) => {
    const el = column();
    el.getBoundingClientRect = () =>
      ({ height: Math.max(height, parseFloat(el.style.minHeight) || 0) }) as DOMRect;
  };
  const column = () => document.querySelector<HTMLElement>("[data-find-region] > div")!;

  beforeEach(() => {
    observers.clear();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        mine = new Set<{ el: Element; tell: ResizeObserverCallback }>();
        constructor(private tell: ResizeObserverCallback) {}
        observe(el: Element) {
          const watch = { el, tell: this.tell };
          this.mine.add(watch);
          observers.add(watch);
        }
        unobserve() {}
        disconnect() {
          for (const watch of this.mine) observers.delete(watch);
        }
      },
    );
  });

  const answer = openings[2]![1];
  it.each([
    ["the answer is taller", 921, 720],
    ["the window is wider", 880, 740],
  ])("is kept until %s", async (_, height, width) => {
    const view = await mount(stream([asked()], 1));
    await layOut(900);
    expect(column().style.minHeight).toBe("");
    await view.rerender(stream([asked(), answer], 2));
    expect(column().style.minHeight).toBe("900px");
    await layOut(860);
    await layOut(892);
    expect(column().style.minHeight).toBe("900px");
    await layOut(height, width);
    expect(column().style.minHeight).toBe("");
  });

  it("stands before anything of the update looks at the page", async () => {
    const seen: string[] = [];
    const look = (who: string) => seen.push(`${who} ${column().style.minHeight}`);
    function Line({ name }: { name: string }) {
      useLayoutEffect(() => {
        look(`${name} comes`);
        return () => void look(`${name} goes`);
      }, [name]);
      return null;
    }
    function View({ waiting }: { waiting: boolean }) {
      const viewport = useRef<HTMLDivElement>(null);
      const name = waiting ? "row" : "answer";
      return createElement(
        "div",
        { ref: viewport, "data-find-region": "" },
        createElement("div", null, createElement(Line, { key: name, name })),
        createElement(AnswerRoom, { viewport, waiting }),
      );
    }
    const view = await mount(createElement(View, { waiting: true }));
    await layOut(900);
    seen.length = 0;
    await view.rerender(createElement(View, { waiting: false }));
    expect(seen).toEqual(["row goes 900px", "answer comes 900px"]);
    await layOut(901);
    expect(column().style.minHeight).toBe("");
    await view.rerender(createElement(View, { waiting: true }));
    expect(column().style.minHeight).toBe("");
  });

  it("is kept for an answer that comes before the browser drew the row", async () => {
    const view = await mount(stream([asked()], 1));
    stands(900);
    await view.rerender(stream([asked(), answer], 2));
    expect(column().style.minHeight).toBe("900px");
  });

  it("is not kept in a conversation that never waited", async () => {
    await mount(stream([asked(), answer], 1));
    await layOut(900);
    expect(column().style.minHeight).toBe("");
  });
});

describe("what says so already", () => {
  const message = asked();
  const cases: [string, ChatItem[], boolean][] = [
    ["the run is over", [message], false],
    ["nothing was said yet", [], true],
    ["the reply is on screen", [message, openings[2]![1]], true],
    ["the tool's own group runs", [message, tool(true)], true],
    [
      "a steer waits for the tool",
      [message, tool(false), { kind: "user_steering", id: 3, text: "Wait", atMs: NOW }],
      true,
    ],
    [
      "its tools are still being connected",
      [message, { kind: "mcp_connect", id: 2, servers: ["docs"], running: true }],
      true,
    ],
  ];
  it.each(cases)("no row while %s", (_, items, running) => {
    expect(awaitedAnswer(items, running)).toBeNull();
  });

  const compacted: ChatItem = {
    kind: "compaction",
    id: 9,
    running: false,
    beginTsMs: NOW,
    durationMs: 2_000,
  } as ChatItem;
  it.each([
    ["a finished reply", { kind: "task_stats", id: 3 } as ChatItem, null],
    ["a finished step", tool(true), { id: 9, sinceMs: NOW + 2_000 }],
  ])("after a compaction that follows %s", (_, before, expected) => {
    expect(awaitedAnswer([message, before, compacted], true)).toEqual(expected);
  });

  it("waits again once the tools are connected, from then on", () => {
    const connected: ChatItem = {
      kind: "mcp_connect",
      id: 2,
      servers: ["docs"],
      running: false,
      beginTsMs: NOW,
      durationMs: 3_000,
    };
    expect(awaitedAnswer([message, connected], true)).toEqual({ id: 2, sinceMs: NOW + 3_000 });
  });
});
