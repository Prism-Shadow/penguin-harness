// @vitest-environment jsdom
/**
 * Who draws a reply (`ChatModule.replyRenderers`), through the transcript.
 *
 * - A plugin that draws replies gets every one whole, prose included, and is told which one the
 *   reader can answer; what it fills lands in the message box.
 * - Without one, a reply is the app's Markdown: no tag shows, and a line says that something is
 *   missing, but only once the plugins loaded at run time are known.
 * - A plugin whose component throws leaves that reply to the app.
 * - Copy takes the reply as text.
 * - Each reply of the conversation gets its own terminal, older ones too; a subagent's gets none.
 */
import { createElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import type { ReplyBodyProps, ReplyRenderer, ReplyTerminal } from "@prismshadow/penguin-web-plugin";
import { ClipboardWriterProvider } from "@prismshadow/penguin-ui";
import { MessageStream } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import type { StreamRenderContext } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import {
  setReplyRenderers,
  setRuntimeReplyRenderers,
} from "@prismshadow/penguin-library-session/web/chat/reply-renderers";
import { type ChatItem, LocaleProvider, S, ThemeProvider } from "@prismshadow/penguin-web/internal";
import { click, mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

const writeClipboard = vi.fn(async (_text: string) => true);
const fill = vi.fn((_text: string) => {});
const REPLY = 'Rain.\n\n<Card title="Sky">\nSun.\n</Card>';

const ITEMS: ChatItem[] = [
  { kind: "user_text", id: 1, text: "one", atMs: 1 },
  { kind: "assistant_text", id: 2, text: "First.", streaming: false },
  { kind: "user_text", id: 3, text: "two", atMs: 2 },
  { kind: "assistant_text", id: 4, text: REPLY, streaming: false },
  { kind: "task_stats", id: 5, stats: null, assistantText: REPLY } as unknown as ChatItem,
];

const drawsAll: ReplyRenderer = {
  Body: ({ text, canAnswer, fill, replyKey }: ReplyBodyProps) =>
    createElement(
      "button",
      { "data-reply": replyKey, disabled: !canAnswer, onClick: () => fill("Sun") },
      `drawn: ${text}`,
    ),
  plain: (text) => text.replaceAll("<", "["),
};

beforeEach(() => {
  writeClipboard.mockClear();
  fill.mockClear();
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  stubLocalStorage(memoryStorage());
});
afterEach(async () => {
  await unmountAll();
  setReplyRenderers([]);
  setRuntimeReplyRenderers(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function show(more: Partial<StreamRenderContext> = {}): Promise<HTMLElement> {
  const ctx = {
    pendingApprovals: new Map(),
    onApprove: async () => {},
    origin: [],
    taskRunning: false,
    answering: { conversation: "s-1", fill },
    a2uiActions: { interactive: true, fill, lang: "en" as const },
    ...more,
  };
  const stream = createElement(MessageStream, {
    items: ITEMS,
    version: 1,
    ctx,
    onAddExcerpt: () => {},
  });
  const page = createElement(MemoryRouter, { initialEntries: ["/chat/s-1"] }, stream);
  const { container } = await mount(
    createElement(
      LocaleProvider,
      null,
      createElement(
        ThemeProvider,
        null,
        createElement(ClipboardWriterProvider, { write: writeClipboard }, page),
      ),
    ),
  );
  return container;
}

const copyReply = async (container: HTMLElement) =>
  click(container.querySelector(`[aria-label="${S.chat.copyReply}"]`)!);

it("hands every whole reply to the plugin that draws them", async () => {
  setRuntimeReplyRenderers([{ renderer: drawsAll, from: "sky", order: 1 }]);
  const container = await show();
  const [first, last] = [...container.querySelectorAll<HTMLButtonElement>("[data-reply]")];
  expect(first!.textContent).toBe("drawn: First.");
  expect(last!.textContent).toBe(`drawn: ${REPLY}`);
  expect(first!.disabled).toBe(true);
  expect(first!.dataset.reply).not.toBe(last!.dataset.reply);
  await click(last!);
  expect(fill).toHaveBeenCalledExactlyOnceWith("Sun");
  await copyReply(container);
  expect(writeClipboard).toHaveBeenCalledWith(REPLY.replaceAll("<", "["));
});

it("draws a reply itself when no plugin does, without its tags, and says what is missing", async () => {
  const container = await show();
  expect(container.textContent).toContain("Sun.");
  expect(container.textContent).not.toContain("Card");
  expect(container.textContent).not.toContain(S.chat.replyNeedsPlugin);
  await copyReply(container);
  expect(writeClipboard).toHaveBeenCalledWith("Rain.\n\nSun.\n\n");

  setRuntimeReplyRenderers([]);
  await unmountAll();
  expect((await show()).textContent).toContain(S.chat.replyNeedsPlugin);
});

it("keeps a reply readable when its plugin fails on it", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const broken: ReplyRenderer = {
    Body: ({ text }) => {
      if (text.includes("<Card")) throw new Error("cannot draw");
      return createElement("p", null, `drawn: ${text}`);
    },
    plain: () => {
      throw new Error("cannot read");
    },
  };
  setRuntimeReplyRenderers([{ renderer: broken, from: "sky", order: 1 }]);
  const container = await show();
  expect(container.textContent).toContain("drawn: First.");
  expect(container.textContent).toContain("Sun.");
  expect(container.textContent).not.toContain("<Card");
  await copyReply(container);
  expect(writeClipboard).toHaveBeenCalledWith("Rain.\n\nSun.\n\n");
});

it("gives each reply of the conversation a terminal of its own, and a subagent's none", async () => {
  const draws: ReplyRenderer = {
    Body: ({ terminal }) => createElement("p", { className: "at" }, terminal?.place ?? "none"),
    plain: (text) => text,
  };
  setRuntimeReplyRenderers([{ renderer: draws, from: "sky", order: 1 }]);
  const terminal = (place: string): ReplyTerminal => ({
    place,
    start: () => Promise.reject(new Error("not here")),
    find: () => Promise.resolve(null),
  });
  const answering = { conversation: "s-1", fill, terminal };
  const places = (page: HTMLElement) =>
    [...page.querySelectorAll(".at")].map((each) => each.textContent);
  const own = places(await show({ answering }));
  expect(own).not.toContain("none");
  expect(new Set(own).size).toBe(2);
  await unmountAll();
  expect(places(await show({ answering, origin: ["helper"] }))).toEqual(["none", "none"]);
});
