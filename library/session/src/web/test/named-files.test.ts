// @vitest-environment jsdom
/**
 * The cards that list the files a conversation's replies name (named-files.ts,
 * message-files-card.tsx) stand where they stay.
 *
 * - Given a conversation opened for the first time, its messages are shown together with the cards:
 *   once the server has said which files exist, or after a while without them. Replies that name
 *   none are shown at once.
 * - Given a conversation shown before, its cards are there before the server answers, and one
 *   request asks for all of them again. The cards stay when it cannot answer.
 * - Given a file that is gone since, its card keeps its rows while it is on the screen and drops
 *   the file once it is off it, or on the next visit.
 */
import { act, createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider, type ChatItem } from "@prismshadow/penguin-web/internal";
import { MessageFilesCard } from "@prismshadow/penguin-library-session/web/chat/message-files-card";
import {
  FILES_WAIT_MS,
  useNamedFiles,
} from "@prismshadow/penguin-library-session/web/chat/named-files";
import { resetAllSessionUiSnapshots } from "@prismshadow/penguin-library-session/web/chat/session-ui-state";
import { mount, settle, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

const reply = (id: number, text: string) =>
  ({ kind: "task_stats", id, stats: null, assistantText: text }) as ChatItem;
const ITEMS = [reply(1, "Wrote `src/a.ts` and `src/b.ts`."), reply(2, "Now `docs/c.md`.")];

/** A page showing these replies: the cards, or "waiting" while its messages are held back. */
function Page({ items = ITEMS }: { items?: ChatItem[] }) {
  const { files, settled } = useNamedFiles({
    scopeKey: "me:project",
    sessionId: "s1",
    workspace: "/ws",
    arrived: true,
    items,
    older: [],
  });
  if (!settled) return "waiting";
  return items.map((item) =>
    item.kind === "task_stats"
      ? h(MessageFilesCard, {
          key: item.id,
          text: item.assistantText,
          workspace: "/ws",
          files,
          onOpenFile: () => {},
        })
      : null,
  );
}
const open = (items?: ChatItem[]) => mount(h(LocaleProvider, null, h(Page, items && { items })));
const text = () => document.body.textContent ?? "";
const server = (existing: string[]) => () => json({ existing });
const unanswered = () => new Promise<Response>(() => {});

/** Puts every observed element on the screen or off it. */
let show = (_onScreen: boolean): void => {};

beforeEach(() => {
  stubLocalStorage(memoryStorage());
  const watching = new Map<object, (onScreen: boolean) => void>();
  let onScreen = true;
  show = (now) => {
    onScreen = now;
    for (const tell of [...watching.values()]) tell(now);
  };
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(private readonly told: (entries: { isIntersecting: boolean }[]) => void) {}
      observe() {
        const tell = (isIntersecting: boolean) => this.told([{ isIntersecting }]);
        watching.set(this, tell);
        queueMicrotask(() => tell(onScreen));
      }
      disconnect() {
        watching.delete(this);
      }
    },
  );
});
afterEach(async () => {
  await unmountAll();
  resetAllSessionUiSnapshots();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a conversation opened for the first time", () => {
  it("shows its messages together with the cards of the files that exist", async () => {
    let answer = (_: Response): void => {};
    const { requests } = stubFetch(() => new Promise((resolve) => (answer = resolve)));
    await open();
    expect(text()).toBe("waiting");
    expect(requests.map((r) => r.body)).toEqual([{ paths: ["src/a.ts", "src/b.ts", "docs/c.md"] }]);

    await act(async () => answer(json({ existing: ["src/a.ts", "docs/c.md"] })));
    await waitFor(() => text() !== "waiting");
    expect(text()).toContain("a.ts");
    expect(text()).toContain("c.md");
    expect(text()).not.toContain("b.ts");
  });

  it("shows its messages without the cards when the server takes long", async () => {
    vi.useFakeTimers();
    stubFetch(unanswered);
    await open();
    await act(async () => vi.advanceTimersByTime(FILES_WAIT_MS - 1));
    expect(text()).toBe("waiting");
    await act(async () => vi.advanceTimersByTime(1));
    expect(text()).toBe("");
  });

  it("does not wait for replies that name no file", async () => {
    const { requests } = stubFetch(unanswered);
    await open([reply(1, "Run `pnpm test`.")]);
    expect(text()).toBe("");
    expect(requests).toEqual([]);
  });
});

describe("a conversation shown again", () => {
  /** Visits the page once with all its files there, and leaves it. */
  async function visited() {
    const fake = stubFetch(server(["src/a.ts", "src/b.ts", "docs/c.md"]));
    const page = await open();
    await waitFor(() => text().includes("c.md"));
    await page.unmount();
    fake.requests.length = 0;
    return fake;
  }

  it("has its cards before the server answers, and asks for all of them at once", async () => {
    const fake = await visited();
    fake.answer(unanswered);
    await open();
    for (const name of ["a.ts", "b.ts", "c.md"]) expect(text()).toContain(name);
    expect(fake.requests.map((r) => r.body)).toEqual([
      { paths: ["src/a.ts", "src/b.ts", "docs/c.md"] },
    ]);
  });

  it("keeps its cards when the server cannot answer", async () => {
    const fake = await visited();
    fake.answer(() => apiError(500, "internal"));
    await open();
    await settle();
    for (const name of ["a.ts", "b.ts", "c.md"]) expect(text()).toContain(name);
  });

  it("drops a file that is gone once its card is off the screen", async () => {
    const fake = await visited();
    fake.answer(server(["src/a.ts", "docs/c.md"]));
    await open();
    await settle();
    expect(text()).toContain("b.ts");
    await act(async () => show(false));
    expect(text()).toContain("a.ts");
    expect(text()).not.toContain("b.ts");
  });

  it("drops a file that is gone on the next visit when its card never left the screen", async () => {
    const fake = await visited();
    fake.answer(server(["src/a.ts", "docs/c.md"]));
    const page = await open();
    await settle();
    await page.unmount();
    fake.answer(unanswered);
    await open();
    expect(text()).toContain("a.ts");
    expect(text()).not.toContain("b.ts");
  });
});
