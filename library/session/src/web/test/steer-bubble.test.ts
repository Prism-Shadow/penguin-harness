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
 * - Given what the harness tells a running Task (a persistent goal's limit), it is the collapsed
 *   card of any harness-injected input.
 * - Given steers not delivered yet, each is one row: 「排队中」, its words on one line, the count
 *   of what it carried, and Interrupt, Recall and Copy in view, acting on that message. Nothing
 *   is drawn when none waits.
 */
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { MessageStream } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import { QueuedSteering } from "@prismshadow/penguin-library-session/web/chat/queued-steering";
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

async function showStream(items: ChatItem[], ctx: StreamRenderContext = CTX): Promise<HTMLElement> {
  const { container } = await mount(
    createElement(
      LocaleProvider,
      null,
      createElement(
        ThemeProvider,
        null,
        createElement(
          MemoryRouter,
          { initialEntries: ["/chat/s-1"] },
          createElement(MessageStream, { items, version: 1, ctx, onAddExcerpt: () => {} }),
        ),
      ),
    ),
  );
  return container;
}

/** What the stream drew for one message: its rows, without the outline's anchor around a prompt. */
async function drawn(items: ChatItem[]): Promise<string> {
  const container = await showStream(items);
  const column = container.querySelector(".max-w-3xl")!;
  const anchor = column.querySelector("[data-outline-anchor]");
  return (anchor ?? column).innerHTML;
}

/** The row (bubble and footer) holding `text`. */
function rowOf(container: HTMLElement, text: string): HTMLElement {
  const bubble = [...container.querySelectorAll<HTMLElement>(".ui-edge")].find(
    (b) => b.textContent === text,
  );
  expect(bubble).toBeDefined();
  return bubble!.closest<HTMLElement>(".group")!;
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
    // The row is its own hover group, inside no other: the reply's containers sit beside it.
    expect(row.parentElement!.closest(".group")).toBeNull();
  });

  it("appears at once, with no entrance, when it takes the place of its queued row", async () => {
    const arrived = await showStream([
      { kind: "user_steering", id: 1, text: "Hold on.", atMs: AT },
    ]);
    expect(rowOf(arrived, "Hold on.").classList.contains("anim-msg")).toBe(true);
    await unmountAll();
    const replaced = await showStream([
      { kind: "user_steering", id: 1, text: "Hold on.", atMs: AT, replacesPending: true },
    ]);
    expect(rowOf(replaced, "Hold on.").classList.contains("anim-msg")).toBe(false);
  });
});

describe("what the harness tells a running Task", () => {
  it("is the card of a harness-injected input, not the person's bubble", async () => {
    const text = "This persistent goal has reached its deadline.";
    const round = await drawn([{ kind: "user_text", id: 1, text, atMs: AT, sender: "harness" }]);
    const told = await drawn([{ kind: "background_notice", id: 1, text, atMs: AT }]);
    expect(told).toContain(S.chat.harnessInjected);
    expect(told).toContain(round);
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

  it("draws nothing when none waits", async () => {
    const container = await showTray([]);
    expect(container.innerHTML).toBe("");
  });
});
