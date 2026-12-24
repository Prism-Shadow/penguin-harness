/**
 * Nobody's typed words vanish because of something typed elsewhere: a draft's save against an
 * account that another device writes too (lib/account-sync/sync.ts), and a box against the stored
 * draft that another window writes too (box-draft.ts).
 *
 * - A save that began before the other device's names what it began at. The account answers with
 *   what it holds, both devices' words are joined in the cache, the box hears of it, and the
 *   joined draft is stored; the save after that is an ordinary one.
 * - A message sent on the other device is gone here too, also from a browser that was offline:
 *   only what was typed since is left. While it is on its way out, a save here waits.
 * - A save that got through and whose answer was lost puts no word in twice, and one that did not
 *   costs none: every word of two people who type with pauses is there once, whatever is late.
 * - Where an edit began is written down before its words, so that another window that answers them
 *   at once begins at the same. An answer older than a save made meanwhile is read again.
 * - A draft that was changed elsewhere is read once the other side pauses, when a box shows it,
 *   and not when this browser wrote it itself; what another window has still to save is joined to
 *   it. A server from before `known` works as it did.
 * - A box that can't take words in just now stores what is typed in it beside them, and gets them
 *   later. The other window may be an old one, which names no versions.
 * - Given two windows that take in the same words at the same moment, each before it has seen what
 *   the other stored, no word is lost, whichever write is last, and they stop writing.
 */
import type { ServerEvent } from "@prismshadow/penguin-server/api";
import { draftMark } from "@prismshadow/penguin-server/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoxDraft, type ShowText } from "../src/lib/account-sync/box-draft";
import { syncedStorage } from "../src/lib/account-sync/cache";
import { joinDrafts } from "../src/lib/account-sync/join-drafts";
import { joinText } from "../src/lib/account-sync/join-text";
import {
  DRAFT_READ_MS,
  draftsImportedKey,
  flushAccountSync,
  startAccountSync,
  stopAccountSync,
  syncPendingKey,
  watchDraft,
  type DraftChange,
} from "../src/lib/account-sync/sync";
import { apiError, json, stubFetch, type FakeFetch, type FetchRequest } from "./helpers/fetch";
import { memoryStorage, stubLocalStorage, type MemoryStorage } from "./helpers/storage";

const heard = vi.hoisted(() => ({ fn: (_event: unknown): void => {} }));
vi.mock("../src/lib/amsp/user-events", () => ({
  subscribeUserEvents: (fn: (event: unknown) => void) => {
    heard.fn = fn;
    return () => {};
  },
}));

const KEY = "session:s1";
/** Numbers from 0 to 1 that are the same in every run. */
function numbers(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a * 48_271) % 2_147_483_647;
    return a / 2_147_483_647;
  };
}
const CACHE = "penguin.chatDraft.session.ann.s1";
const draft = (text: string, more: object = {}) => ({ text, ...more });

describe("a draft that another device writes too", () => {
  /** What the account holds; null for a draft that was sent or emptied. */
  let account: Map<string, unknown>;
  let store: MemoryStorage;
  let fetch: FakeFetch;
  let before: (req: FetchRequest) => Response | undefined;
  let after: () => Response | undefined;
  let older: boolean;
  /** How long a request takes; the server has read or written the draft at half of it. */
  let late: (req: FetchRequest) => number;

  const answer = (req: FetchRequest): Response => {
    if (req.path === "/api/me/prefs") return json({ prefs: {} });
    if (req.path !== "/api/me/drafts") return apiError(404, "not_found");
    if (req.method === "GET") {
      const only = [...account].filter(([key]) => (req.query.get("key") ?? key) === key);
      return json({
        drafts: Object.fromEntries(only.filter(([, value]) => value !== null)),
        emptied: only.filter(([, value]) => value === null).map(([key]) => key),
      });
    }
    const { drafts, known } = req.body as {
      drafts: Record<string, unknown>;
      known?: Record<string, string[]>;
    };
    const held: Record<string, unknown> = {};
    const text = (value: unknown) => (value === null ? null : JSON.stringify(value));
    for (const [key, value] of Object.entries(drafts)) {
      const stored = account.get(key) ?? null;
      const isKnown = older || known?.[key]?.includes(draftMark(text(stored))) !== false;
      if (account.has(key) && !isKnown && text(stored) !== text(value)) held[key] = stored;
      else account.set(key, value);
    }
    return older ? new Response(null, { status: 204 }) : json({ held });
  };
  const elsewhere = (value: unknown) => {
    account.set(KEY, value);
    const mark = draftMark(value === null ? null : JSON.stringify(value));
    heard.fn({ type: "drafts_changed", drafts: { [KEY]: mark } } satisfies ServerEvent);
  };
  const cached = () => JSON.parse(store.getItem(CACHE) ?? "null") as { text: string } | null;
  const type = (text: string) => syncedStorage.setItem(CACHE, JSON.stringify(draft(text)));
  const saves = () => fetch.requests.filter(({ method }) => method === "PATCH").length;

  beforeEach(() => {
    vi.useFakeTimers();
    account = new Map();
    older = false;
    before = after = () => undefined;
    late = () => 0;
    store = stubLocalStorage(memoryStorage({ [draftsImportedKey("ann")]: "1" }));
    const passed = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    fetch = stubFetch((req) => {
      const ms = late(req);
      const answered = () => before(req) ?? ((res) => after() ?? res)(answer(req));
      if (ms === 0) return answered();
      return passed(ms / 2).then(() => {
        const res = answered();
        return passed(ms / 2).then(() => res);
      });
    });
  });
  afterEach(() => {
    stopAccountSync();
    vi.useRealTimers();
  });

  it("keeps the words of both, and tells the box", async () => {
    await startAccountSync("ann");
    const changes: DraftChange[] = [];
    const stop = watchDraft(CACHE, (change) => changes.push(change));
    account.set(KEY, draft("words from A"));
    type("x");
    await flushAccountSync();
    expect(cached()).toEqual(draft("words from A\nx"));
    expect(changes.map(({ from, gone }) => ({ from, gone }))).toEqual([
      { from: "account", gone: false },
    ]);
    await vi.advanceTimersByTimeAsync(0);
    expect(account.get(KEY)).toEqual(draft("words from A\nx"));
    expect(store.getItem(syncPendingKey("ann"))).toBeNull();

    type("words from A\nxy");
    await flushAccountSync();
    expect(account.get(KEY)).toEqual(draft("words from A\nxy"));
    expect(saves()).toBe(3);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(saves()).toBe(3);
    stop();
  });

  it("leaves only what was typed since of a message sent elsewhere, also after a reload", async () => {
    account.set(KEY, draft("hello"));
    await startAccountSync("ann");
    before = ({ method }) => (method === "PATCH" ? apiError(503, "unavailable") : undefined);
    type("hello x");
    await flushAccountSync();
    stopAccountSync();
    account.set(KEY, null);
    before = () => undefined;
    await startAccountSync("ann");
    expect(cached()).toEqual(draft("x"));
    await vi.advanceTimersByTimeAsync(0);
    expect(account.get(KEY)).toEqual(draft("x"));
  });

  it("keeps the words that were stored when the draft was dropped to make room", async () => {
    account.set(KEY, draft("hello"));
    await startAccountSync("ann");
    account.delete(KEY);
    type("hello you");
    await flushAccountSync();
    expect(account.get(KEY)).toEqual(draft("hello you"));
  });

  it("waits while a message is on its way out of the draft elsewhere", async () => {
    account.set(KEY, draft("hello"));
    await startAccountSync("ann");
    elsewhere(draft("hello", { sending: { sentAt: "t", text: "hello" } }));
    type("hello x");
    await flushAccountSync();
    expect(cached()).toEqual(draft("hello x"));
    elsewhere(null);
    await vi.advanceTimersByTimeAsync(10);
    expect(cached()).toEqual(draft("x"));
    expect(account.get(KEY)).toEqual(draft("x"));
  });

  it("joins while a message of this page waits for a connection, and takes it out alone", async () => {
    account.set(KEY, draft("hello"));
    await startAccountSync("ann");
    const mark = { sentAt: "t", text: "hello" };
    account.set(KEY, draft("hello there"));
    syncedStorage.setItem(CACHE, JSON.stringify(draft("hello", { sending: mark })));
    await flushAccountSync();
    await vi.advanceTimersByTimeAsync(10);
    expect(cached()).toEqual(draft("hello there", { sending: mark }));
    expect(account.get(KEY)).toEqual(cached());
  });

  it("takes in a draft whose sender is gone after a while", async () => {
    account.set(KEY, draft("hello"));
    await startAccountSync("ann");
    const stop = watchDraft(CACHE, () => {});
    elsewhere(draft("hello you", { sending: { sentAt: "t", text: "hello" } }));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(cached()).toEqual(draft("hello"));
    await vi.advanceTimersByTimeAsync(70_000);
    expect(cached()?.text).toBe("hello you");
    stop();
  });

  it("puts no word in twice when a save got through and its answer was lost", async () => {
    await startAccountSync("ann");
    after = () => apiError(502, "bad_gateway");
    type("mine");
    await flushAccountSync();
    after = () => undefined;
    // The other device has read it, and goes on from there.
    account.set(KEY, draft("mine\ntheirs"));
    type("mine too");
    await flushAccountSync();
    expect(cached()).toEqual(draft("mine too\ntheirs"));
  });

  it("reads what changed elsewhere for the box that shows it, and nothing it wrote itself", async () => {
    await startAccountSync("ann");
    const reads = () => fetch.requests.filter(({ query }) => query.has("key")).length;
    elsewhere(draft("one"));
    await vi.advanceTimersByTimeAsync(DRAFT_READ_MS);
    expect(reads()).toBe(0);
    const stop = watchDraft(CACHE, () => {});
    await vi.advanceTimersByTimeAsync(0);
    expect(cached()).toEqual(draft("one"));
    // Several changes in a row are read once.
    for (const text of ["one t", "one tw", "one two"]) {
      elsewhere(draft(text));
      await vi.advanceTimersByTimeAsync(DRAFT_READ_MS / 2);
    }
    await vi.advanceTimersByTimeAsync(DRAFT_READ_MS);
    expect(cached()).toEqual(draft("one two"));
    expect(reads()).toBe(2);
    type("one two three");
    await flushAccountSync();
    elsewhere(draft("one two three"));
    await vi.advanceTimersByTimeAsync(DRAFT_READ_MS);
    expect(reads()).toBe(2);
    elsewhere(null);
    await vi.advanceTimersByTimeAsync(DRAFT_READ_MS);
    expect(cached()).toBeNull();
    stop();
  });

  it("reads nothing over what another window of this browser has still to save", async () => {
    account.set(KEY, draft("one"));
    await startAccountSync("ann");
    const stop = watchDraft(CACHE, () => {});
    /** What the other window does: it writes the draft, and where that edit began. */
    const otherWindow = (text: string, was: object) => {
      store.setItem(CACHE, JSON.stringify(draft(text)));
      const starts = { [KEY]: { was: JSON.stringify(was), tried: [] } };
      store.setItem(syncPendingKey("ann"), JSON.stringify({ prefs: [], drafts: [KEY], starts }));
    };
    elsewhere(draft("one two"));
    otherWindow("one two three", draft("one two"));
    await vi.advanceTimersByTimeAsync(DRAFT_READ_MS);
    expect(cached()).toEqual(draft("one two three"));
    elsewhere(draft("zero one two"));
    await vi.advanceTimersByTimeAsync(DRAFT_READ_MS + 10);
    expect(cached()).toEqual(draft("zero one two three"));
    expect(account.get(KEY)).toEqual(draft("zero one two three"));
    stop();
  });

  it("writes down where an edit begins before another window can see it", async () => {
    account.set(KEY, draft("one"));
    await startAccountSync("ann");
    /** What is written down as the other windows are told of a change of the draft. */
    const seen: unknown[] = [];
    const journal = () => JSON.parse(store.getItem(syncPendingKey("ann")) ?? "{}") as Journal;
    interface Journal {
      starts?: Record<string, unknown>;
    }
    const { setItem, removeItem } = store;
    const look = (key: string) => void (key === CACHE && seen.push(journal().starts?.[KEY]));
    store.setItem = (key, value) => (look(key), setItem(key, value));
    store.removeItem = (key) => (look(key), removeItem(key));
    const began = { was: JSON.stringify(draft("one")), tried: [] };
    type("one two");
    expect(seen.splice(0)).toEqual([began]);
    await flushAccountSync();
    // Taken in from another device: the next edit begins at what the account holds.
    account.set(KEY, draft("zero one two"));
    type("one two three");
    before = ({ method }) =>
      method === "PATCH" && saves() > 2 ? apiError(503, "unavailable") : undefined;
    seen.splice(0);
    await flushAccountSync();
    expect(seen).toEqual([{ was: JSON.stringify(draft("zero one two")), tried: [] }]);
    before = () => undefined;
    await flushAccountSync();
    const now = JSON.stringify(cached());
    seen.splice(0);
    syncedStorage.removeItem(CACHE);
    expect(seen[0]).toEqual({ was: now, tried: [] });
  });

  it("takes no answer for new that is older than a save made meanwhile", async () => {
    account.set(KEY, draft("one"));
    await startAccountSync("ann");
    const stop = watchDraft(CACHE, () => {});
    // The read is answered from what was there, and arrives after another window's save.
    late = ({ method }) => (method === "GET" ? 300 : 0);
    elsewhere(draft("one two"));
    await vi.advanceTimersByTimeAsync(DRAFT_READ_MS + 200);
    store.setItem(CACHE, JSON.stringify(draft("one two three")));
    account.set(KEY, draft("one two three"));
    await vi.advanceTimersByTimeAsync(110);
    expect(cached()).toEqual(draft("one two three"));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(cached()).toEqual(draft("one two three"));
    expect(account.get(KEY)).toEqual(draft("one two three"));
    stop();
  });

  /**
   * This page types with pauses, also within a word, while someone else writes in the same draft.
   * Every answer takes its time, and in some runs a few are lost.
   */
  const together = async (seed: number) => {
    const next = numbers(seed + 1);
    const chinese = seed % 3 === 0;
    const loses = seed % 4 === 3;
    const word = (who: "a" | "b", i: number) =>
      chinese
        ? `${who === "a" ? "甲" : "乙"}${String.fromCharCode(0x5200 + i)}，`
        : `${who === "a" ? "ant" : "bee"}${i} `;
    await startAccountSync("ann");
    late = () => 20 + next() * 600;
    after = () => (loses && next() < 0.2 ? apiError(502, "bad_gateway") : undefined);

    let [box, caret] = ["", 0];
    const read = () => store.getItem(CACHE);
    const write = (value: object) => syncedStorage.setItem(CACHE, JSON.stringify(value));
    const slot = new BoxDraft<{ text?: string }>({ read, write }, {});
    const show: ShowText = (text, place) => {
      [box, caret] = [text, place(caret)];
      return true;
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const save = (gone: DraftChange["gone"] = false) => {
      clearTimeout(timer);
      slot.save({ text: box }, show, gone);
    };
    const stop = watchDraft(CACHE, ({ gone }) => save(gone));
    const press = (letter: string) => {
      box = box.slice(0, caret) + letter + box.slice(caret);
      caret += letter.length;
      clearTimeout(timer);
      timer = setTimeout(save, 300);
    };

    let there = { seen: "", box: "", caret: 0 };
    const readThere = () => {
      const now = (account.get(KEY) as { text?: string } | undefined)?.text ?? "";
      const { text, place } = joinText(there.seen, now, there.box);
      there = { seen: text, box: text, caret: place(there.caret) };
      if (text !== now) elsewhere({ text });
    };
    const pressThere = (letter: string) => {
      const { seen, box: text, caret: at } = there;
      const typed = text.slice(0, at) + letter + text.slice(at);
      there = { seen, box: typed, caret: at + letter.length };
    };
    for (let i = 0; i < 24; i += 1) {
      for (const letter of word("a", i)) {
        press(letter);
        await vi.advanceTimersByTimeAsync(next() < 0.15 ? 300 + next() * 900 : 45);
      }
      for (const letter of word("b", i)) pressThere(letter);
      if (next() < 0.5) readThere();
    }
    readThere();
    late = () => 20;
    after = () => undefined;
    for (let i = 0; i < 6; i += 1) {
      await vi.advanceTimersByTimeAsync(40_000);
      readThere();
    }
    const calm = fetch.requests.length;
    await vi.advanceTimersByTimeAsync(120_000);
    stop();
    const words = [...Array(24).keys()].flatMap((i) => [word("a", i).trim(), word("b", i).trim()]);
    const found = chinese ? (box.match(/[甲乙].，/gu) ?? []) : box.split(/\s+/).filter(Boolean);
    expect(found.toSorted()).toEqual(words.toSorted());
    expect([there.box, cached()?.text]).toEqual([box, box]);
    expect(fetch.requests.length - calm).toBe(0);
  };
  it.each(Array.from({ length: 120 }, (_, seed) => seed))(
    "keeps every word once while both type (%i)",
    (seed) => together(seed),
  );

  it("saves as before to a server that knows no marks", async () => {
    older = true;
    await startAccountSync("ann");
    account.set(KEY, draft("words from A"));
    type("x");
    await flushAccountSync();
    expect(account.get(KEY)).toEqual(draft("x"));
    expect(store.getItem(syncPendingKey("ann"))).toBeNull();
  });
});

describe("a box and its stored draft", () => {
  let stored: string | null;
  let box: string;
  let canTake: boolean;
  const show: ShowText = (text) => {
    if (canTake) box = text;
    return canTake;
  };
  const open = (text: string, v?: Record<string, number>) => {
    stored = text === "" ? null : JSON.stringify({ text, v });
    box = text;
    canTake = true;
    return new BoxDraft<{ text?: string; v?: Record<string, number> }>(
      {
        read: () => stored,
        write: (draft) => void (stored = draft.text ? JSON.stringify(draft) : null),
      },
      { text, ...(v ? { v } : {}) },
    );
  };
  const words = () => (JSON.parse(stored ?? "{}") as { text?: string }).text ?? "";

  it("holds the words of two windows", () => {
    const draft = open("");
    stored = JSON.stringify({ text: "from the other window" });
    box = "x";
    draft.save({ text: box }, show);
    expect([box, words()]).toEqual(["from the other window\nx", "from the other window\nx"]);
  });

  it("stores beside them what is typed while the box can't take them, and gives them later", () => {
    const draft = open("so");
    stored = JSON.stringify({ text: "first so" });
    canTake = false;
    for (box of ["so n", "so ni", "so 你"]) expect(draft.save({ text: box }, show)).toBeNull();
    expect([box, words()]).toEqual(["so 你", "first so 你"]);
    expect(draft.isBehind).toBe(true);
    canTake = true;
    draft.save({ text: box }, show);
    expect([box, words()]).toEqual(["first so 你", "first so 你"]);
    expect(draft.isBehind).toBe(false);
  });

  it.each([
    ["has gone", null],
    ["is going", "null"],
  ])("empties with a message sent in the other window, whose draft %s", (_name, left) => {
    const draft = open("hello");
    stored = left;
    box = "hello x";
    draft.save({ text: box }, show, true);
    expect([box, words()]).toEqual(["x", "x"]);

    const other = open("hello");
    stored = left;
    other.save({ text: "hello" }, show, true);
    expect([box, stored]).toEqual(["", null]);
  });

  describe.each([
    ["that names its versions", { phone: 2, laptop: 2 }],
    ["from a page that knew of none", undefined],
  ])("once a draft %s is emptied", (_name, v) => {
    const old = "mine phone yellow";
    const ended = Object.fromEntries(Object.entries(v ?? {}).map(([page, n]) => [page, -n]));
    const fromPhone = (text: string) =>
      void (stored = JSON.stringify({ text, v: { ...ended, new: 1 } }));

    it.each([
      ["known", v ?? true],
      ["not known", true],
    ] as const)("elsewhere, takes in words the old one had too (versions %s)", (_known, gone) => {
      const draft = open(old, v);
      stored = null;
      draft.save({ text: box }, show, gone);
      expect(box).toBe("");
      fromPhone("mine");
      draft.save({ text: box }, show);
      expect([box, words()]).toEqual(["mine", "mine"]);
    });

    it("here, takes them in as well, beside what was typed here since", () => {
      const draft = open(old, v);
      draft.save({ text: (box = "") }, show);
      expect(stored).toBeNull();
      fromPhone("mine");
      draft.save({ text: box }, show);
      expect([box, words()]).toEqual(["mine", "mine"]);

      const other = open(old, v);
      other.save({ text: (box = "") }, show);
      other.save({ text: (box = "phone") }, show);
      fromPhone("mine");
      other.save({ text: box }, show);
      expect(box.split(/\s+/).toSorted()).toEqual(["mine", "phone"]);
      expect(words()).toBe(box);
    });
  });

  it("loses what went when a draft was emptied and typed on elsewhere before it heard of that", () => {
    const draft = open("phone mine", { phone: 2, laptop: 2 });
    stored = JSON.stringify({ text: "phone", v: { phone: -2, laptop: -2, new: 1 } });
    draft.save({ text: "phone mine too" }, show);
    expect([box, words()]).toEqual(["phone\ntoo", "phone\ntoo"]);
  });

  it("says in what is written after an emptied draft which writes ended with that", () => {
    const v = { phone: 2, laptop: 2 };
    const versions = () => (JSON.parse(stored!) as { v: object }).v;
    const here = open("mine", v);
    here.save({ text: (box = "") }, show);
    here.save({ text: (box = "mine") }, show);
    expect(Object.values(versions())).toEqual([-2, -2, expect.any(Number)]);
    expect(Object.values(versions()).at(-1)).toBeGreaterThan(0);

    const there = open("mine", v);
    stored = null;
    there.save({ text: "mine x" }, show, v);
    expect(box).toBe("x");
    expect(Object.values(versions())).toEqual([-2, -2, expect.any(Number)]);
    expect(Object.values(versions()).at(-1)).toBeGreaterThan(0);
  });

  it("brings nothing back when a window that has not heard of the emptying writes the old text", () => {
    const v = { phone: 2, laptop: 2 };
    for (const isHere of [true, false]) {
      const draft = open("sent words", v);
      if (!isHere) stored = null;
      draft.save({ text: isHere ? (box = "") : box }, show, isHere ? false : v);
      stored = JSON.stringify({ text: "sent words x", v: { ...v, window: 1 } });
      draft.save({ text: box }, show);
      expect([box.trim(), words()]).toEqual(["x", box]);
    }
  });

  it("keeps its words when the browser stores none, or lost them", () => {
    const draft = open("hello");
    stored = null;
    draft.save({ text: "hello you" }, show);
    expect([box, words()]).toEqual(["hello", "hello you"]);

    const blocked = new BoxDraft<{ text?: string }>({ read: () => null, write: () => {} }, {});
    box = "a";
    for (const text of ["a", "ab", ""]) blocked.save({ text }, show);
    expect(box).toBe("a");
  });

  it("keeps its words when an old page, which names no versions, writes over them", () => {
    const draft = open("hello");
    box = "hello one";
    draft.save({ text: box }, show);
    stored = JSON.stringify({ text: "hello two" });
    draft.save({ text: box }, show);
    expect(words().split(/\s+/).toSorted()).toEqual(["hello", "one", "two"]);
    expect(box).toBe(words());
    const now = stored;
    draft.save({ text: box }, show);
    expect(stored).toBe(now);
  });

  it("takes a folder with its machine, or neither", () => {
    let kept: object = { text: "", workspace: "/here" };
    const slot = {
      read: () => JSON.stringify(kept),
      write: (draft: object) => void (kept = draft),
    };
    const draft = new BoxDraft<Folder>(slot, { text: "", workspace: "/here" });
    interface Folder {
      text?: string;
      workspace?: string;
      machineId?: string;
    }
    kept = { text: "", workspace: "/there", machineId: "m1" };
    draft.save({ text: "", workspace: "/mine" }, show);
    expect(kept).toMatchObject({ workspace: "/mine" });
    expect(kept).not.toHaveProperty("machineId");
  });
});

describe("two devices by turns", () => {
  /** One types, empties and types again from a few words; the other hears of the last state alone. */
  const byTurns = (seed: number, v?: Record<string, number>) => {
    const next = numbers(seed + 1);
    const pick = <T>(from: readonly T[]) => from[Math.floor(next() * from.length)]!;
    const devices = [0, 1].map(() => {
      const own = {
        box: "mine phone",
        stored: JSON.stringify({ text: "mine phone", v }) as string | null,
      };
      const draft = new BoxDraft<{ text?: string; v?: Record<string, number> }>(
        {
          read: () => own.stored,
          write: (left) => void (own.stored = left.text ? JSON.stringify(left) : null),
        },
        { text: own.box, ...(v ? { v } : {}) },
      );
      const save = (gone: Record<string, number> | boolean = false) =>
        void draft.save({ text: own.box }, (text) => ((own.box = text), true), gone);
      return { own, save };
    });
    const said: string[] = [];
    for (let turn = 0; turn < 12; turn += 1) {
      const me = next() < 0.5 ? 0 : 1;
      const [{ own, save }, other] = [devices[me]!, devices[1 - me]!];
      for (let n = 1 + Math.floor(next() * 3); n > 0; n -= 1) {
        const words = own.box.split(" ").filter(Boolean);
        const kind = next();
        if (kind < 0.35) words.length = 0;
        else if (kind < 0.5) words.splice(Math.floor(next() * words.length), 1);
        else words.push(pick(["mine", "phone", "yes"]));
        own.box = words.join(" ");
        save();
      }
      said.push(`${me}: ${own.box}`);
      const before = other.own.stored;
      if (before === own.stored) continue;
      other.own.stored = own.stored;
      const known = (JSON.parse(before ?? "{}") as { v?: Record<string, number> }).v;
      other.save(own.stored === null && (known ?? true));
      expect(other.own.box, said.join(" | ")).toBe(own.box);
      expect(other.own.stored === null, said.join(" | ")).toBe(own.box === "");
    }
  };
  it.each([
    ["that names versions", { laptop: 2, phone: 1 }],
    ["of an old page", undefined],
  ])("hold the same text after every turn, from a draft %s", (_name, v) => {
    for (let seed = 0; seed < 3_000; seed += 1) byTurns(seed, v);
  });
});

describe("a draft that is emptied and sent many times", () => {
  type Stored = { text: string; v?: Record<string, number> };
  const wordsOf = (text: string) => text.split(/\s+/).filter(Boolean);
  const versionsIn = (stored: string | null) =>
    stored === null ? undefined : (JSON.parse(stored) as Stored).v;

  /**
   * Devices of one account. A save goes there when it knows what is held, and is joined with that
   * otherwise (sync.ts); news comes late, twice, or as one for several changes.
   */
  const devices = (seed: number, count: number) => {
    const next = numbers(seed + 1);
    let account: string | null = null;
    /** Words that stood in a box when it was emptied. */
    const removed = new Set<string>();
    const typed: string[] = [];
    let ends = 0;
    const all = Array.from({ length: count }, () => {
      const own = {
        box: "",
        cache: null as string | null,
        base: null as string | null,
        pending: false,
        edits: 0,
        answers: [] as Array<{ value: string | null; asked: string }>,
      };
      const draft = new BoxDraft<{ text?: string; v?: Record<string, number> }>(
        {
          read: () => own.cache,
          write: (left) => {
            own.cache = left.text ? JSON.stringify(left) : null;
            own.pending = true;
            own.edits += 1;
          },
        },
        {},
      );
      const show: ShowText = (text) => ((own.box = text), true);
      const save = () => void draft.save({ text: own.box }, show);
      const take = (value: string | null, base: string | null) => {
        const before = own.cache;
        [own.cache, own.base, own.pending] = [value, base, value !== base];
        if (before === value) return;
        const change: DraftChange = {
          from: "account",
          before,
          gone: value === null && (versionsIn(before) ?? true),
        };
        draft.save({ text: own.box }, show, change.gone, before);
      };
      const push = () => {
        if (!own.pending) return;
        if (account === own.base || account === own.cache) {
          account = own.base = own.cache;
          own.pending = false;
          return;
        }
        const [was, theirs, mine] = [own.base, account, own.cache].map(
          (json) => JSON.parse(json ?? "null") as unknown,
        );
        const joined = joinDrafts("session", was, theirs, mine);
        take(joined === null ? null : JSON.stringify(joined), account);
      };
      /** An answer counts only while nothing was written or saved here since it was asked for. */
      const stand = () => JSON.stringify([own.cache, own.base, own.edits]);
      const ask = () => void own.answers.push({ value: account, asked: stand() });
      const hear = (twice: boolean) => {
        const answer = twice ? own.answers[0] : own.answers.shift();
        if (answer === undefined || own.pending || answer.asked !== stand()) return;
        take(answer.value, answer.value);
      };
      const press = (i: number) => {
        const kind = next();
        if (kind < 0.3 && own.box !== "") {
          for (const word of wordsOf(own.box)) removed.add(word);
          own.box = "";
          ends += 1;
        } else {
          const word = `w${i}`;
          typed.push(word);
          own.box += ` ${word}`;
        }
        // An emptied box is stored at once, a typed one after a pause.
        if (own.box === "" || next() < 0.8) save();
      };
      return { own, save, push, ask, hear, press };
    });
    for (let i = 0; i < 110; i += 1) {
      const device = all[Math.floor(next() * count)]!;
      device.press(i);
      for (const { push, ask, hear } of all) {
        if (next() < 0.5) push();
        if (next() < 0.5) ask();
        if (next() < 0.5) hear(next() < 0.3);
      }
    }
    for (const { save } of all) save();
    for (let i = 0; i < 12; i += 1)
      for (const { own, push, ask, hear } of all) {
        own.answers = [];
        push();
        ask();
        hear(false);
      }
    for (const { own } of all) expect(own.box).toBe(all[0]!.own.box);
    const left = wordsOf(all[0]!.own.box);
    const lost = typed.filter((word) => !removed.has(word) && !left.includes(word));
    return { lost, ends, back: left.filter((word) => removed.has(word)).length };
  };

  /** Two windows that hear of each other's writes late, and a phone whose words both take in. */
  const windows = (seed: number) => {
    const next = numbers(seed + 1);
    type Message = { by: number; value: string | null; before: string | null };
    const toBrowser: Message[][] = [[], []];
    const removed = new Set<string>();
    const typed: string[] = [];
    let ends = 0;
    const both = [0, 1].map((me) => {
      const own = { box: "", view: null as string | null, open: 0, heard: [] as Message[] };
      const write = (left: { text?: string }) => {
        const before = own.view;
        own.view = left.text ? JSON.stringify(left) : null;
        // A write that changes nothing is none (cache.ts).
        if (own.view === before) return;
        own.open += 1;
        toBrowser[me]!.push({ by: me, value: own.view, before });
      };
      const draft = new BoxDraft<{ text?: string; v?: Record<string, number> }>(
        { read: () => own.view, write },
        {},
      );
      const save = (change?: DraftChange) =>
        void draft.save({ text: own.box }, (text) => ((own.box = text), true), change?.gone);
      return { own, write, save };
    });
    const step = (): boolean => {
      const moves: (() => void)[] = [];
      for (const sent of toBrowser)
        if (sent.length > 0)
          moves.push(() => {
            const message = sent.shift()!;
            for (const { own } of both) own.heard.push(message);
          });
      for (const [me, { own, save }] of both.entries())
        if (own.heard.length > 0)
          moves.push(() => {
            const { by, value, before } = own.heard.shift()!;
            if (by === me) return void (own.open -= 1);
            if (own.open === 0) own.view = value;
            const change: DraftChange = {
              from: "window",
              before,
              gone: value === null && (versionsIn(before) ?? true),
            };
            for (let n = next() < 0.2 ? 2 : 1; n > 0; n -= 1) save(change);
          });
      if (moves.length === 0) return false;
      moves[Math.floor(next() * moves.length)]!();
      return true;
    };
    const rest = () => {
      let steps = 0;
      while (step() && steps < 2_000) steps += 1;
      expect(steps, "writes until both rest").toBeLessThan(2_000);
    };
    for (let i = 0; i < 110; i += 1) {
      if (next() < 0.2) {
        rest();
        const phone = `phone${i}`;
        typed.push(phone);
        const stored = JSON.parse(both[0]!.own.view ?? "{}") as Partial<Stored>;
        const known = Object.entries(stored.v ?? {}).find(
          ([page, write]) => page.startsWith("phone") && write > 0,
        );
        const v = { ...stored.v, [known?.[0] ?? phone]: (known?.[1] ?? 0) + 1 };
        const text = `${phone} ${stored.text ?? ""}`.trim();
        // What is typed in this moment stands in no store yet.
        for (const [me, { own }] of both.entries()) {
          if (next() < 0.5) continue;
          typed.push(`own${me}x${i}`);
          own.box += ` own${me}x${i}`;
        }
        for (const { write, save } of both) {
          write({ text, v } as Stored);
          save();
        }
      }
      for (const [me, { own, save }] of both.entries()) {
        if (next() < 0.4) continue;
        // One person empties one window, and not the other before that has heard of it.
        const isGoing = [...toBrowser.flat(), ...both.flatMap((one) => one.own.heard)].some(
          ({ value }) => value === null,
        );
        if (next() < 0.6 && own.box !== "" && !isGoing) {
          for (const word of wordsOf(own.box)) removed.add(word);
          own.box = "";
          ends += 1;
        } else {
          typed.push(`win${me}x${i}`);
          own.box += ` win${me}x${i}`;
        }
        save();
      }
      for (let n = next() * 6; n > 1; n -= 1) step();
    }
    rest();
    expect(both[0]!.own.box).toBe(both[1]!.own.box);
    const left = wordsOf(both[0]!.own.box);
    const lost = typed.filter((word) => !removed.has(word) && !left.includes(word));
    return { lost, ends, back: left.filter((word) => removed.has(word)).length };
  };

  /**
   * One person at one box after the other, each on a device of its own. In a box the store lags
   * behind what is typed, a message goes out while more is typed behind it, with a space or
   * without, and the same letters come again later. What a box holds arrives at the others before
   * the person does; news of older states can still come late.
   */
  const person = (seed: number, count: number) => {
    const next = numbers(seed + 1);
    type Draft = { text?: string; v?: Record<string, number> };
    let account: string | null = null;
    let shouldBe = "";
    let ends = 0;
    const faults: string[] = [];
    const boxes = Array.from({ length: count }, () => {
      const own = { box: "", cache: null as string | null };
      const draft = new BoxDraft<Draft>(
        {
          read: () => own.cache,
          write: (left) => void (own.cache = left.text ? JSON.stringify(left) : null),
        },
        {},
      );
      const show: ShowText = (text) => ((own.box = text), true);
      const save = () => void draft.save({ text: own.box }, show);
      const hear = (value: string | null) => {
        const before = own.cache;
        if (before === value) return;
        own.cache = value;
        draft.save({ text: own.box }, show, value === null && (versionsIn(before) ?? true), before);
      };
      return { own, save, hear };
    });
    for (let i = 0; i < 60; i += 1) {
      const { own, save } = boxes[Math.floor(next() * count)]!;
      for (let n = 1 + Math.floor(next() * 4); n > 0; n -= 1) {
        // The same few words over and over.
        own.box += `${next() < 0.6 ? " " : ""}${["yes", "no", "the words"][Math.floor(next() * 3)]}`;
        if (next() < 0.5) save();
      }
      const kind = next();
      if (kind < 0.7) {
        ends += 1;
        // Deleted, or sent; its answer finds more typed by then, which nothing has stored.
        save();
        const rest = kind < 0.3 ? "" : ["yes", " no", "the words", ""][Math.floor(next() * 4)]!;
        own.box = rest.trimStart();
      }
      save();
      shouldBe = own.box;
      account = own.cache;
      for (const { hear } of boxes) hear(account);
      for (const other of boxes)
        if (other.own.box.trim() !== shouldBe.trim())
          faults.push(`${i}: "${other.own.box}" for "${shouldBe}"`);
    }
    return { faults, ends };
  };

  it.each([1, 2, 3])("holds what one person left in it, and nothing else: %i boxes", (count) => {
    const runs = Array.from({ length: 400 }, (_, seed) => person(seed, count));
    expect(runs.reduce((sum, { ends }) => sum + ends, 0) / runs.length).toBeGreaterThan(20);
    expect(runs.flatMap(({ faults }) => faults).slice(0, 5)).toEqual([]);
  });

  it.each([
    ["two devices", (seed: number) => devices(seed, 2)],
    ["three devices", (seed: number) => devices(seed, 3)],
    ["two windows and a phone", windows],
  ])("loses no word nobody took away: %s", (_name, play) => {
    const runs = Array.from({ length: 400 }, (_, seed) => ({ seed, ...play(seed) }));
    const all = (value: (run: (typeof runs)[number]) => number) =>
      runs.reduce((sum, run) => sum + value(run), 0);
    expect(all(({ ends }) => ends) / runs.length).toBeGreaterThan(20);
    const hurt = runs.filter(({ lost }) => lost.length > 0);
    expect(`${hurt.length} of ${runs.length} runs lost ${all(({ lost }) => lost.length)}`).toBe(
      `0 of ${runs.length} runs lost 0`,
    );
    // Both sides wrote and emptied at the same moment: rather a word again than one too few.
    expect(runs.filter(({ back }) => back > 0).length / runs.length).toBeLessThan(0.1);
  });
});

describe("two windows of a browser", () => {
  /**
   * Each window has the store as it last heard of it. Its own write counts there at once, and
   * reaches the browser, and from there the other one, a moment later.
   */
  const together = (seed: number) => {
    const next = numbers(seed + 1);
    const start = JSON.stringify({ text: "start" });
    type Message = { by: number; value: string };
    const toBrowser: Message[][] = [[], []];
    const windows = [0, 1].map((me) => {
      const [view, own] = [{ value: start }, { box: "start", open: 0 }];
      const write = (draft: object) => {
        view.value = JSON.stringify(draft);
        own.open += 1;
        toBrowser[me]!.push({ by: me, value: view.value });
      };
      const slot = new BoxDraft<{ text?: string }>(
        { read: () => view.value, write },
        { text: "start" },
      );
      const save = () =>
        void slot.save({ text: own.box }, (text) => {
          own.box = text;
          return true;
        });
      return { view, own, write, save, heard: [] as Message[] };
    });
    const step = (): boolean => {
      const moves: (() => void)[] = [];
      for (const sent of toBrowser)
        if (sent.length > 0)
          moves.push(() => {
            const message = sent.shift()!;
            for (const { heard } of windows) heard.push(message);
          });
      for (const [me, { view, own, save, heard }] of windows.entries())
        if (heard.length > 0)
          moves.push(() => {
            const { by, value } = heard.shift()!;
            if (by === me) own.open -= 1;
            else {
              if (own.open === 0) view.value = value;
              save();
            }
          });
      if (moves.length === 0) return false;
      moves[Math.floor(next() * moves.length)]!();
      return true;
    };
    const typed: string[] = ["start"];
    for (let i = 0; i < 12; i += 1) {
      const both = next() < 0.4;
      for (const [me, { own, write, save, view }] of windows.entries()) {
        if (!both && next() < 0.5) continue;
        if (both && i % 3 === 0) {
          // The phone's words, which each window takes in from the account.
          const phone = `phone${i}`;
          if (!typed.includes(phone)) typed.push(phone);
          const stored = JSON.parse(view.value) as { text: string; v?: object };
          write({ text: `${phone} ${stored.text}`, v: { ...stored.v, phone: i } });
        } else {
          const word = `${me === 0 ? "ant" : "bee"}${i}`;
          typed.push(word);
          own.box += ` ${word}`;
        }
        save();
      }
      for (let n = next() * 6; n > 1; n -= 1) step();
    }
    let steps = 0;
    while (step() && steps < 2_000) steps += 1;
    expect(steps).toBeLessThan(2_000);
    for (const { own } of windows)
      for (const word of typed) expect(own.box.split(/\s+/)).toContain(word);
    expect(windows[0]!.own.box).toBe(windows[1]!.own.box);
    expect(windows[0]!.view.value).toBe(windows[1]!.view.value);
    return windows[0]!.own.box.split(/\s+/).length - typed.length;
  };
  it("lose no word, whichever writes last, and come to rest with the same text", () => {
    // A word can come out twice when both windows write at once, but seldom.
    const twice = Array.from({ length: 400 }, (_, seed) => together(seed));
    expect(twice.filter((extra) => extra !== 0).length).toBeLessThan(40);
    expect(Math.max(...twice)).toBeLessThan(4);
  });
});
