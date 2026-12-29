// @vitest-environment jsdom
/**
 * A steering message — sent while a Task runs — is the person's message like any other once
 * the agent has taken it in (MessageStream, SentMessage), and a quiet row of the composer's
 * queued tray until then (queued-steering.tsx).
 */
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { MessageStream } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import {
  QueuedSteering,
  queuedWords,
} from "@prismshadow/penguin-library-session/web/chat/queued-steering";
import type { StreamRenderContext } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import { type ChatItem, LocaleProvider, S, ThemeProvider } from "@prismshadow/penguin-web/internal";
import { click, mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

const AT = Date.parse("2026-12-14T08:30:00.000Z");

const CTX: StreamRenderContext = {
  pendingApprovals: new Map(),
  onApprove: async () => {},
  origin: [],
  taskRunning: true,
};

beforeEach(() => {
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
  vi.unstubAllGlobals();
});

function stream(items: ChatItem[], version = 1, ctx: StreamRenderContext = CTX) {
  return createElement(
    LocaleProvider,
    null,
    createElement(
      ThemeProvider,
      null,
      createElement(
        MemoryRouter,
        { initialEntries: ["/chat/s-1"] },
        createElement(MessageStream, { items, version, ctx, onAddExcerpt: () => {} }),
      ),
    ),
  );
}

async function showStream(items: ChatItem[], ctx: StreamRenderContext = CTX): Promise<HTMLElement> {
  const { container } = await mount(stream(items, 1, ctx));
  return container;
}

/**
 * What the stream drew for one message: its rows, without the outline's anchor around a prompt or
 * the line that waits for the answer.
 */
async function drawn(items: ChatItem[]): Promise<string> {
  const container = await showStream(items);
  const column = container.querySelector(".max-w-3xl")!;
  const anchor = column.querySelector("[data-outline-anchor]");
  const rows = (anchor ?? column).cloneNode(true) as HTMLElement;
  rows.querySelector("[data-slot=waiting-row]")?.parentElement?.remove();
  // The kit's generated element ids differ per mount; the markup around them is what compares.
  return rows.innerHTML.replace(/ id="base-ui-[^"]*"/g, "");
}

describe("a delivered steer is the person's message", () => {
  it("is drawn exactly as a prompt with the same words, link and all", async () => {
    const words = "Also check https://docs.example.test/guide please.";
    const prompt = await drawn([{ kind: "user_text", id: 1, text: words, atMs: AT }]);
    const steer = await drawn([{ kind: "user_steering", id: 1, text: words, atMs: AT }]);
    expect(steer).toBe(prompt);
  });

  it("folds its Skills block into the banner a prompt shows", async () => {
    const words = "[use_skills]\nskills: code-review\n[/use_skills]\n\nLook at the diff too.";
    const prompt = await drawn([{ kind: "user_text", id: 1, text: words, atMs: AT }]);
    const steer = await drawn([{ kind: "user_steering", id: 1, text: words, atMs: AT }]);
    expect(steer).toBe(prompt);
    expect(steer).not.toContain("[use_skills]");
  });
});

describe("steers not delivered yet", () => {
  const interrupt = vi.fn((_id: string) => {});
  const recall = vi.fn((_id: string) => {});
  const WAITING = [
    { id: "st-1", text: "Hold on,\n\nskip the tests.", images: 2, audio: 1, files: 1 },
    { id: "st-2", text: "And summarize.", images: 0, files: 0 },
  ];

  beforeEach(() => {
    interrupt.mockClear();
    recall.mockClear();
  });

  async function showTray(items: typeof WAITING): Promise<HTMLElement> {
    const { container } = await mount(
      createElement(
        LocaleProvider,
        null,
        createElement(QueuedSteering, { items, onInterrupt: interrupt, onRecall: recall }),
      ),
    );
    return container;
  }

  it("lists each as one row: status, words on one line, what it carried, its actions", async () => {
    const container = await showTray(WAITING);
    const rows = [...container.querySelectorAll("li")];
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringMatching(
        new RegExp(
          `^${S.chat.steerQueued}Hold on, skip the tests\\.${S.chat.imagesInMessage(2)} · ${S.chat.audioInMessage(1)} · ${S.chat.filesInMessage(1)}${S.chat.interruptQueued}`,
        ),
      ),
      expect.stringMatching(
        new RegExp(`^${S.chat.steerQueued}And summarize\\.${S.chat.interruptQueued}`),
      ),
    ]);
    expect(container.querySelector("ul")!.getAttribute("aria-label")).toBe(S.chat.steerQueuedList);
  });

  it("sends that message now on Interrupt, and takes it back on Recall", async () => {
    const container = await showTray(WAITING);
    const second = container.querySelectorAll("li")[1]!;
    const interruptButton = [...second.querySelectorAll("button")].find(
      (b) => b.textContent === S.chat.interruptQueued,
    )!;
    await click(interruptButton);
    await click(second.querySelector(`button[aria-label="${S.chat.recallQueued}"]`)!);
    expect(interrupt).toHaveBeenCalledExactlyOnceWith("st-2");
    expect(recall).toHaveBeenCalledExactlyOnceWith("st-2");
    expect(second.querySelector(`button[aria-label="${S.chat.copyMessage}"]`)).not.toBeNull();
  });

  it("a follow-up's row counts what its text cannot show, a recording too", () => {
    expect(queuedWords({ text: "Listen\n to this", images: 0, audio: 1, files: 0 })).toEqual({
      text: "Listen to this",
      meta: S.chat.audioInMessage(1),
    });
  });
});
