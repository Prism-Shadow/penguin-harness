// @vitest-environment jsdom
/**
 * A steering message — sent while a Task runs — is the person's message like any other once
 * the agent has taken it in (MessageStream, SentMessage), and a quiet row of the composer's
 * queued tray until then (queued-steering.tsx).
 *
 * - Given a delivered steer, it is drawn exactly as a prompt with the same words is: the same
 *   bubble, the same footer, its Skills banner and its images where a prompt's go.
 * - Given a reply around it, the steer stands apart from the reply as a prompt does, so
 *   pointing at it lights none of the reply's footer.
 * - Given a delivery that took the place of its queued row, it appears at once, with no entrance.
 * - Given steers not delivered yet, each is one row: 「排队中」, its words on one line, the count
 *   of what it carried, and Interrupt, Recall and Copy in view, acting on that message. Nothing
 *   is drawn when none waits.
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
const PICTURE = "data:image/png;base64,AAAA";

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
 * What the stream drew for one message: its rows, without the top-level block around them (a
 * prompt's outline anchor, a steer's entrance box).
 */
async function drawn(items: ChatItem[]): Promise<string> {
  const container = await showStream(items);
  const column = container.querySelector(".max-w-3xl")!;
  const block = column.querySelector("[data-outline-anchor]") ?? column.firstElementChild;
  // The kit's generated element ids differ per mount; the markup around them is what compares.
  return (block ?? column).innerHTML.replace(/ id="base-ui-[^"]*"/g, "");
}

/** The row (bubble and footer, the kit Message) holding `text`. */
function rowOf(container: HTMLElement, text: string): HTMLElement {
  const bubble = [...container.querySelectorAll<HTMLElement>('[data-slot="bubble-content"]')].find(
    (b) => b.textContent === text,
  );
  expect(bubble).toBeDefined();
  return bubble!.closest<HTMLElement>('[data-slot="message"]')!;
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

  it("draws its images above its text, as a prompt's", async () => {
    const prompt = await drawn([
      { kind: "user_text", id: 1, text: "These two.", atMs: AT },
      { kind: "user_image", id: 2, imageUrl: PICTURE },
    ]);
    const steer = await drawn([
      { kind: "user_steering", id: 1, text: "These two.", images: [PICTURE], atMs: AT },
    ]);
    expect(steer).toBe(prompt);
    expect(steer.indexOf("<img")).toBeLessThan(steer.indexOf("These two."));
  });

  it("stands apart from the reply around it, so pointing at it lights none of the reply's footer", async () => {
    const container = await showStream([
      { kind: "user_text", id: 1, text: "Start the review.", atMs: AT },
      { kind: "assistant_text", id: 2, text: "Reading the diff.", streaming: false },
      { kind: "user_steering", id: 3, text: "Skip the tests.", atMs: AT },
      { kind: "assistant_text", id: 4, text: "Skipping them.", streaming: false },
    ]);
    const row = rowOf(container, "Skip the tests.");
    // The row is its own hover group (the kit Message's group/message), inside no turn's group:
    // the reply's containers sit beside it.
    expect(row.classList.contains("group/message")).toBe(true);
    expect(row.closest(".group")).toBeNull();
  });

  it("appears at once, with no entrance, when it takes the place of its queued row", async () => {
    // The stream's entrance is a Web Animation (lib/motion-token.ts riseIn) on a top-level block
    // added at the end once the conversation painted: watch which blocks it runs on.
    const root = document.documentElement;
    root.style.setProperty("--duration-spring-spatial-default", "300ms");
    const animate = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "animate", { value: animate, configurable: true });
    try {
      const prompt: ChatItem = { kind: "user_text", id: 1, text: "Start the review.", atMs: AT };
      const { container, rerender } = await mount(stream([prompt]));
      // Painted: the frame after the conversation first showed messages.
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const rose = (text: string) =>
        animate.mock.contexts.some((el) => (el as HTMLElement).contains(rowOf(container, text)));

      await rerender(
        stream([prompt, { kind: "user_steering", id: 2, text: "Hold on.", atMs: AT }], 2),
      );
      expect(rose("Hold on.")).toBe(true);

      await rerender(
        stream(
          [
            prompt,
            { kind: "user_steering", id: 2, text: "Hold on.", atMs: AT },
            { kind: "user_steering", id: 3, text: "Skip it.", atMs: AT, replacesPending: true },
          ],
          3,
        ),
      );
      expect(rose("Skip it.")).toBe(false);
    } finally {
      delete (HTMLElement.prototype as { animate?: unknown }).animate;
      root.style.removeProperty("--duration-spring-spatial-default");
    }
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

  it("draws no row when none waits", async () => {
    const container = await showTray([]);
    // The list stays for the last row's way out; empty, it is hidden by its style.
    expect(container.querySelector("ul")!.childElementCount).toBe(0);
  });
});
