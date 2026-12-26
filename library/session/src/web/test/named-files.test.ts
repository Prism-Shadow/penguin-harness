// @vitest-environment jsdom
/**
 * The cards that list the files a conversation's replies name (named-files.ts,
 * message-files-card.tsx) stand where they stay, and so does what else its messages draw later
 * than their text (reply-ready.ts).
 *
 * - Given a conversation opened for the first time, its cards are there with its messages: the server
 *   says beside them which files exist, and is asked nothing. A reply that ended after it looked is
 *   asked about.
 * - Given files it said nothing of, the messages wait for the answer to that question, or are shown
 *   after a while without it. What it says later joins the cards once they are off the screen, or on
 *   the next visit. Replies that name no file are shown at once.
 * - Given pictures and diagrams in its last replies, or a card of memories nobody has looked for yet,
 *   its messages wait for them in the same way. Pictures further up are not waited for.
 * - Given a conversation shown before, its cards are there before the server answers, and one
 *   request asks for all of them again. The cards stay when it cannot answer.
 * - Given a Task that ends, on the screen or while another conversation is, its reply's card goes by
 *   what is there now: a file an earlier reply named before it existed is listed at once, one named
 *   again is listed again, one that is gone is not.
 * - Given a file that is gone since, its card keeps its rows while it is on the screen and drops
 *   the file once it is off it, or on the next visit.
 */
import { act, createElement as h, Profiler } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LocaleProvider,
  type ChatItem,
  type NamedFilesReading,
} from "@prismshadow/penguin-web/internal";
import { MessageFilesCard } from "@prismshadow/penguin-library-session/web/chat/message-files-card";
import {
  useNamedFiles,
  type NamedFiles,
} from "@prismshadow/penguin-library-session/web/chat/named-files";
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

  it("draws a card once when nothing was learnt between its render and the page's reveal", async () => {
    stubFetch(unanswered);
    let renders = 0;
    const files = {
      shown: false,
      existing: () => new Set(["src/a.ts"]),
      unknown: () => [],
      told: () => {},
      ask: () => new Promise<void>(() => {}),
    } as unknown as NamedFiles;
    const card = h(MessageFilesCard, {
      text: "Wrote `src/a.ts`.",
      workspace: "/ws",
      files,
      onOpenFile: () => {},
    });
    const counted = h(Profiler, { id: "card", onRender: () => (renders += 1) }, card);
    await mount(h(LocaleProvider, null, counted));
    expect(text()).toContain("a.ts");
    expect(renders).toBe(1);
  });

  it("asks about the files of a reply that ended after the server looked", async () => {
    const { requests } = stubFetch(server(["docs/c.md"]));
    await open(ITEMS, { existing: ["src/a.ts"], missing: ["src/b.ts", "docs/c.md"], asOf: 1500 });
    await waitFor(() => text().includes("c.md"));
    expect(requests.map((r) => r.body)).toEqual([{ paths: ["docs/c.md"] }]);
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

  it("lists what the server said too late on the next visit", async () => {
    const visit = await opened();
    await visit.unmount();
    stubFetch(unanswered);
    await open();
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

  it("does not wait for replies that name no file", async () => {
    const { requests } = stubFetch(unanswered);
    await open([reply(1, "Run `pnpm test`.")]);
    expect(text()).toBe("");
    expect(requests).toEqual([]);
  });

  it("waits for the pictures of its last two replies", async () => {
    const asked: { src: string; onload: () => void }[] = [];
    vi.stubGlobal(
      "Image",
      class {
        src = "";
        onload = () => {};
        constructor() {
          asked.push(this);
        }
      },
    );
    const said = ["a", "b", "c"].map((name, id) => reply(id, `![](/shots/${name}.png)`));
    await open(said);
    expect(text()).toBe("waiting");
    expect(asked.map((picture) => picture.src)).toEqual(["/shots/b.png", "/shots/c.png"]);
    await act(async () => asked.forEach((picture) => picture.onload()));
    await waitFor(() => text() === "");
  });

  it("waits until it is known which of its memories are still there", async () => {
    const items = [reply(1, "Remembered.")];
    const shown = await mount(page(items, undefined, true));
    expect(text()).toBe("waiting");
    await shown.rerender(page(items));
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

  it("lists a file again that it changed again, and not one that it deleted", async () => {
    const fake = stubFetch(server(["README.md", "out/d.md"]));
    const shown = await open([plan]);
    await waitFor(() => names().length === 1);
    fake.answer(server(["README.md"]));
    await shown.rerender(page([plan, reply(2, "Changed `README.md`, deleted `out/d.md`.")]));
    await waitFor(() => names().length === 2);
    expect(names()[1]).toContain("README.md");
    expect(names()[1]).not.toContain("d.md");
  });

  it("lists what it wrote while another conversation was shown", async () => {
    const fake = stubFetch(server(["README.md"]));
    const visit = await open([plan]);
    await waitFor(() => names().length === 1);
    await visit.unmount();
    fake.answer(server(["README.md", "out/d.md"]));
    await open([plan, reply(2, "Wrote `out/d.md`.")]);
    await waitFor(() => names().length === 2);
    expect(names()[1]).toContain("d.md");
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
    const visit = await open();
    await settle();
    await visit.unmount();
    fake.answer(unanswered);
    await open();
    expect(text()).toContain("a.ts");
    expect(text()).not.toContain("b.ts");
  });
});
