// @vitest-environment jsdom
/**
 * What a stop hook tells the reader (`ChatModule.hookViews`), through the transcript.
 *
 * - The component contributed for that hook draws it from the hook's output; what it fills lands
 *   in the message box, and where there is none it gets no way to fill.
 * - With no component for the hook, or one that throws, the notice shows as Markdown.
 */
import { createElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import type { HookView } from "@prismshadow/penguin-web-plugin";
import { MessageStream } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import { setRuntimeHookViews } from "@prismshadow/penguin-library-session/web/chat/hook-views";
import { type ChatItem, LocaleProvider, ThemeProvider } from "@prismshadow/penguin-web/internal";
import { click, mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

const fill = vi.fn((_text: string) => {});
const ITEMS: ChatItem[] = [
  { kind: "user_text", id: 1, text: "one", atMs: 1 },
  { kind: "assistant_text", id: 2, text: "First.", streaming: false },
  {
    kind: "hook_note",
    id: 3,
    hook: "tune",
    said: "**Better** by 4 points",
    output: { notice: "**Better** by 4 points", score: 82 },
  },
];

const Score: HookView = ({ output, sessionId, fill }) =>
  createElement(
    "button",
    { disabled: fill === undefined, onClick: () => fill?.("Undo it") },
    `${sessionId}: ${output.score}`,
  );

beforeEach(() => {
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
  setRuntimeHookViews(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function show(where: object): Promise<HTMLElement> {
  const stream = createElement(MessageStream, {
    items: ITEMS,
    version: 1,
    ctx: {
      pendingApprovals: new Map(),
      onApprove: async () => {},
      origin: [],
      taskRunning: false,
      ...where,
    },
    onAddExcerpt: () => {},
  });
  const page = createElement(MemoryRouter, { initialEntries: ["/chat/s-1"] }, stream);
  const { container } = await mount(
    createElement(LocaleProvider, null, createElement(ThemeProvider, null, page)),
  );
  return container;
}

const main = { answering: { conversation: "s-1", fill } };
const drawn = (container: HTMLElement) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent?.endsWith(": 82"));

it("is drawn by the component for that hook, which can fill the message box", async () => {
  setRuntimeHookViews([{ hook: "tune", view: Score, from: "tuner", order: 1 }]);
  const card = drawn(await show(main))!;
  expect(card.textContent).toBe("s-1: 82");
  await click(card);
  expect(fill).toHaveBeenCalledExactlyOnceWith("Undo it");
});

it("offers no filling where there is no message box", async () => {
  setRuntimeHookViews([{ hook: "tune", view: Score, from: "tuner", order: 1 }]);
  const card = drawn(await show({ origin: ["s-1", "s-2"] }))!;
  expect(card.textContent).toBe("s-2: 82");
  expect(card.disabled).toBe(true);
});

it("is the notice as Markdown when nothing draws that hook", async () => {
  setRuntimeHookViews([{ hook: "other", view: Score, from: "tuner", order: 1 }]);
  const container = await show(main);
  expect(drawn(container)).toBeUndefined();
  expect(container.querySelector("strong")!.textContent).toBe("Better");
  expect(container.textContent).toContain("by 4 points");
});

it("is the notice as Markdown when its component fails", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const broken: HookView = () => {
    throw new Error("cannot draw");
  };
  setRuntimeHookViews([{ hook: "tune", view: broken, from: "tuner", order: 1 }]);
  expect((await show(main)).textContent).toContain("Better by 4 points");
});
