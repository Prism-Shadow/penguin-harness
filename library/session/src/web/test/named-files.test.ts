// @vitest-environment jsdom
/**
 * The cards that list the files a conversation's replies name (named-files.ts,
 * message-files-card.tsx) stand where they stay, and so does what else its messages draw later
 * than their text (reply-ready.ts).
 */
import { act, createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LocaleProvider,
  type ChatItem,
  type NamedFilesReading,
} from "@prismshadow/penguin-web/internal";
import { MessageFilesCard } from "@prismshadow/penguin-library-session/web/chat/message-files-card";
import { useNamedFiles } from "@prismshadow/penguin-library-session/web/chat/named-files";
import {
  READY_WAIT_MS,
  useReplyReady,
} from "@prismshadow/penguin-library-session/web/chat/reply-ready";
import { resetAllSessionUiSnapshots } from "@prismshadow/penguin-library-session/web/chat/session-ui-state";
import { mount, settle, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

/** A reply; the later ones ended later. */
const reply = (id: number, text: string) =>
  ({ kind: "task_stats", id, stats: null, assistantText: text, atMs: id * 1000 }) as ChatItem;
const ITEMS = [reply(1, "Wrote `src/a.ts` and `src/b.ts`."), reply(2, "Now `docs/c.md`.")];

interface PageProps {
  items?: ChatItem[];
  said?: NamedFilesReading | null;
  memoryUnknown?: boolean;
}
/** A page showing these replies: the cards, or "waiting" while its messages are held back. */
function Page({ items = ITEMS, said = null, memoryUnknown = false }: PageProps) {
  const files = useNamedFiles({
    scopeKey: "me:project",
    sessionId: "s1",
    workspace: "/ws",
    arrived: true,
    items,
    older: [],
    said,
  });
  const ready = useReplyReady({ files, workspace: "/ws", arrived: true, items, memoryUnknown });
  if (!ready) return "waiting";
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
const page = (items?: ChatItem[], said?: NamedFilesReading, memoryUnknown?: boolean) =>
  h(LocaleProvider, null, h(Page, { items, said, memoryUnknown }));
const open = (items?: ChatItem[], said?: NamedFilesReading) => mount(page(items, said));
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
  it("has the cards the server speaks of beside its messages, and asks nothing", async () => {
    const { requests } = stubFetch(unanswered);
    const said = { existing: ["/ws/src/a.ts", "docs/c.md"], missing: ["src/b.ts"], asOf: 3000 };
    await open([reply(1, "Wrote `/ws/src/a.ts` and `src/b.ts`."), ITEMS[1]!], said);
    expect(text()).toContain("a.ts");
    expect(text()).toContain("c.md");
    expect(text()).not.toContain("b.ts");
    expect(requests).toEqual([]);
  });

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

  /** Opens it with one file the server said nothing of, and waits until its messages are shown. */
  async function opened() {
    vi.useFakeTimers();
    let answer = (_: Response): void => {};
    stubFetch(() => new Promise((resolve) => (answer = resolve)));
    const visit = await open(ITEMS, { existing: ["src/a.ts"], missing: ["src/b.ts"], asOf: 3000 });
    await act(async () => vi.advanceTimersByTime(READY_WAIT_MS));
    vi.useRealTimers();
    expect(text()).toContain("a.ts");
    await act(async () => answer(json({ existing: ["docs/c.md"] })));
    await settle();
    return visit;
  }

  it("lists what the server says too late once the card is off the screen", async () => {
    await opened();
    expect(text()).not.toContain("c.md");
    await act(async () => show(false));
    expect(text()).toContain("c.md");
  });

  it("shows its messages without the cards when the server takes long", async () => {
    vi.useFakeTimers();
    stubFetch(unanswered);
    await open();
    await act(async () => vi.advanceTimersByTime(READY_WAIT_MS - 1));
    expect(text()).toBe("waiting");
    await act(async () => vi.advanceTimersByTime(1));
    expect(text()).toBe("");
  });
});

describe("a Task that ends", () => {
  const plan = reply(1, "Plan: read `README.md`, then write `out/d.md`.");
  const names = () =>
    [...document.querySelectorAll("[data-slot=changes]")].map((c) => c.textContent);

  it("lists what it wrote at once, though an earlier reply named it before it existed", async () => {
    const fake = stubFetch(server(["README.md"]));
    const shown = await open([plan]);
    await waitFor(() => names().length === 1);
    fake.answer(server(["README.md", "out/d.md"]));
    await shown.rerender(page([plan, reply(2, "Wrote `out/d.md`, as `README.md` says.")]));
    await waitFor(() => names().length === 2);
    expect(names()[0]).not.toContain("d.md");
    expect(names()[1]).toContain("d.md");
    expect(names()[1]).toContain("README.md");
  });
});

describe("a conversation shown again", () => {
  /** Visits the page once with all its files there, and leaves it. */
  async function visited() {
    const fake = stubFetch(server(["src/a.ts", "src/b.ts", "docs/c.md"]));
    const visit = await open();
    await waitFor(() => text().includes("c.md"));
    await visit.unmount();
    fake.requests.length = 0;
    return fake;
  }

  it("keeps its cards when the server cannot answer", async () => {
    const fake = await visited();
    fake.answer(() => apiError(500, "internal"));
    await open();
    await settle();
    for (const name of ["a.ts", "b.ts", "c.md"]) expect(text()).toContain(name);
  });
});
