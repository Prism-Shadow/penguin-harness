// @vitest-environment jsdom
/**
 * The row under a message the model has not answered yet (waiting-row.tsx), in the transcript.
 */
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { MessageStream } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import type { StreamRenderContext } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import { awaitedAnswer } from "@prismshadow/penguin-library-session/web/chat/waiting-row";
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

  it.each(openings)("leaves in the update that brings %s", async (_, first) => {
    const view = await mount(stream([asked()], 1));
    expect(row()).not.toBeNull();
    await view.rerender(stream([asked(), first], 2));
    expect(row()).toBeNull();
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
});
