// @vitest-environment jsdom
/**
 * The question before a conversation is forked at a reply (fork-question.tsx), from both ways there.
 *
 * - Given a finished reply, when Fork is pressed, in the right-click menu or under the reply, then
 *   the page asks, and nothing is forked until the person says so.
 * - Given the question, when it is cancelled, then nothing is forked.
 */
import { act, createElement as h } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MessageStream } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import type { StreamRenderContext } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import {
  AuthProvider,
  LocaleProvider,
  S,
  ThemeProvider,
  type ChatItem,
} from "@prismshadow/penguin-web/internal";
import { button, click, mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

const position = { fileIndex: 1, ordinal: 7 };
const items: ChatItem[] = [
  { kind: "user_text", id: 1, text: "Which boats?" },
  { kind: "assistant_text", id: 2, text: "Two boats.", streaming: false },
  {
    kind: "task_stats",
    id: 3,
    stats: null,
    assistantText: "Two boats.",
    forkable: true,
    forkPosition: position,
  },
];

beforeEach(() => {
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  stubLocalStorage(memoryStorage());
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

const question = () => document.querySelector("[role=alertdialog]");

async function open() {
  const onFork = vi.fn(async () => {});
  const ctx: StreamRenderContext = {
    pendingApprovals: new Map(),
    onApprove: async () => {},
    origin: [],
    taskRunning: false,
    onFork,
  };
  const stream = h(MessageStream, { items, version: 1, ctx, onAddExcerpt: () => {} });
  const { container } = await mount(
    h(
      MemoryRouter,
      null,
      h(AuthProvider, null, h(LocaleProvider, null, h(ThemeProvider, null, stream))),
    ),
  );
  return { onFork, container };
}

const ways: [string, (container: HTMLElement) => Promise<void>][] = [
  ["the button under the reply", () => click(button(S.chat.forkSession))],
  [
    "the right-click menu",
    async (container) => {
      const words = [...container.querySelectorAll("p")].find(
        (p) => p.textContent === "Two boats.",
      );
      await act(async () => {
        const at = { bubbles: true, cancelable: true, button: 2, clientX: 9, clientY: 9 };
        words!.dispatchEvent(new MouseEvent("contextmenu", at));
      });
      const entry = [...document.querySelectorAll("[role=menuitem]")].find((el) =>
        el.textContent!.includes(S.chat.forkSession),
      );
      await click(entry!);
    },
  ],
];

it.each(ways)("asks first: %s", async (_, press) => {
  const { onFork, container } = await open();
  await press(container);
  expect(question()?.textContent).toContain(S.chat.forkSessionConfirmBody);
  await click(button(S.common.cancel));
  expect(onFork).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(question()).toBeNull());
  await press(container);
  expect(onFork).not.toHaveBeenCalled();
  await click(button(S.chat.forkSessionConfirmAction));
  expect(onFork).toHaveBeenCalledExactlyOnceWith({ assistantText: "Two boats.", position });
});
