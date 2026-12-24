// @vitest-environment jsdom
/**
 * The transcript's rows while a reply runs. The stream model changes its items in place, and the
 * page draws itself again several times a second:
 *
 * - A row whose item says the same is not drawn again.
 * - A row whose item changed is, also when the change is that it ended: a reply's last words, a
 *   tool's output, the servers that answered, a folded text that was fetched.
 * - What answers an approval stays the same function while the conversation does.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, createElement as h, useState } from "react";
import { MemoryRouter } from "react-router";
import {
  MessageItems,
  type StreamRenderContext,
} from "@prismshadow/penguin-library-session/web/chat/message-stream";
import { itemState } from "@prismshadow/penguin-library-session/web/chat/item-state";
import { useMainChatComposer } from "@prismshadow/penguin-library-session/web/chat/session/main-chat-composer";
import { type ChatItem, LocaleProvider, ThemeProvider } from "@prismshadow/penguin-web/internal";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

beforeEach(() => {
  stubLocalStorage(memoryStorage({ "penguin.lang": "en" }));
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
});
afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

const CTX: StreamRenderContext = {
  pendingApprovals: new Map(),
  onApprove: async () => {},
  origin: [],
  taskRunning: true,
};

/** Draws the items, and hands back a function that draws them again as the page does. */
async function transcript(items: ChatItem[], ctx: StreamRenderContext = CTX) {
  let draw = () => {};
  const Rows = () => {
    const [, set] = useState(0);
    draw = () => set((n) => n + 1);
    return h(MessageItems, { items: [...items], ctx });
  };
  const host = await mount(
    h(MemoryRouter, null, h(LocaleProvider, null, h(ThemeProvider, null, h(Rows)))),
  );
  const root = host.container;
  return {
    text: () => root.textContent ?? "",
    html: () => root.innerHTML,
    again: () => act(async () => draw()),
  };
}

const thinking = (id: number): Extract<ChatItem, { kind: "thinking" }> => ({
  kind: "thinking",
  id,
  thinking: "weighing it up",
  streaming: false,
});

it("a row that says the same is not drawn again", async () => {
  let read = 0;
  const ctx = {
    ...CTX,
    taskRunning: false,
    get onRetry() {
      read++;
      return async () => {};
    },
  };
  const page = await transcript([{ kind: "abort", id: 1 }], ctx);
  const once = read;
  expect(once).toBeGreaterThan(0);
  await page.again();
  await page.again();
  expect(read).toBe(once);
});

it("a reply that ends between two draws shows its last words", async () => {
  const reply: Extract<ChatItem, { kind: "assistant_text" }> = {
    kind: "assistant_text",
    id: 1,
    text: "The first",
    streaming: true,
  };
  const page = await transcript([reply]);
  reply.text = "The first and the last words";
  reply.streaming = false;
  await page.again();
  await vi.waitFor(() => expect(page.text()).toContain("the last words"));
});

it("servers that answer end the line that says they are being asked", async () => {
  const servers: Extract<ChatItem, { kind: "mcp_connect" }> = {
    kind: "mcp_connect",
    id: 1,
    servers: ["files"],
    running: true,
  };
  const page = await transcript([servers]);
  const asked = page.text();
  servers.running = false;
  servers.durationMs = 1200;
  servers.toolCount = 3;
  await page.again();
  expect(page.text()).not.toBe(asked);
});

it("a group of steps that is behind the run shows a step that ends", async () => {
  const call: Extract<ChatItem, { kind: "tool_call" }> = {
    kind: "tool_call",
    id: 1,
    toolCallId: "c1",
    name: "exec_command",
    argumentsText: "{}",
    callStreaming: false,
    callComplete: true,
    output: "",
    outputStreaming: false,
    outputComplete: false,
  };
  const page = await transcript([call, { kind: "user_text", id: 2, text: "next" }]);
  const running = page.html();
  call.output = "no";
  call.outputComplete = true;
  call.outputStatus = "fatal";
  await page.again();
  expect(page.html()).not.toBe(running);
  const failed = page.html();
  await page.again();
  expect(page.html()).toBe(failed);
});

it("an item's state is the same object until the item says something else", () => {
  const item = thinking(1);
  const was = itemState(item);
  expect(itemState(item)).toBe(was);
  item.bodyLoad = { doneBytes: 1, totalBytes: 2, error: null };
  expect(itemState(item)).not.toBe(was);
  delete item.bodyLoad;
  item.thinking = "weighing it up, whole";
  const whole = itemState(item);
  expect(whole).not.toBe(was);
  expect(itemState(item)).toBe(whole);
});

it("an item with a stream or a clock of its own never counts as the same", () => {
  const call = {
    kind: "tool_call",
    id: 1,
    toolCallId: "c1",
    name: "run_subagent",
    argumentsText: "{}",
    callStreaming: false,
    callComplete: true,
    output: "ok",
    outputStreaming: false,
    outputComplete: true,
  } as Extract<ChatItem, { kind: "tool_call" }>;
  expect(itemState(call)).toBe(itemState(call));
  call.subagentPointer = "s-2";
  expect(itemState(call)).not.toBe(itemState(call));
});

it("what answers an approval stays the same while the page draws itself again", async () => {
  const seen = new Set<unknown>();
  const held = {
    markLocalDecision: vi.fn(),
    forgetLocalDecision: vi.fn(),
    resolveApproval: vi.fn(),
  };
  const selected = { sessionId: "s-1" } as never;
  let draw = () => {};
  const Host = () => {
    const [, set] = useState(0);
    draw = () => set((n) => n + 1);
    const part = { selected, unanswered: null, handedOn: null, stream: { ...held } };
    seen.add(useMainChatComposer(part as never).onApprove);
    return null;
  };
  await mount(h(LocaleProvider, null, h(Host)));
  await act(async () => draw());
  await act(async () => draw());
  expect(seen.size).toBe(1);
});
