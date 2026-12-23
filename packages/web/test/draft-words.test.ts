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
 * - A save that got through and whose answer was lost puts no word in twice.
 * - A draft that was changed elsewhere is read once the other side pauses, when a box shows it,
 *   and not when this browser wrote it itself; what another window has still to save is joined to
 *   it. A server from before `known` works as it did.
 * - A box that can't take words in just now stores what is typed in it beside them, and gets them
 *   later. After an undo of their insertion they stay stored, and out of the box.
 */
import type { ServerEvent } from "@prismshadow/penguin-server/api";
import { draftMark } from "@prismshadow/penguin-server/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoxDraft, type ShowText } from "../src/lib/account-sync/box-draft";
import { syncedStorage } from "../src/lib/account-sync/cache";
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
    store = stubLocalStorage(memoryStorage({ [draftsImportedKey("ann")]: "1" }));
    fetch = stubFetch((req) => before(req) ?? ((res) => after() ?? res)(answer(req)));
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
    type("hellox");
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
    type("hellox");
    await flushAccountSync();
    expect(cached()).toEqual(draft("hellox"));
    elsewhere(null);
    await vi.advanceTimersByTimeAsync(10);
    expect(cached()).toEqual(draft("x"));
    expect(account.get(KEY)).toEqual(draft("x"));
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
  const open = (text: string) => {
    stored = text === "" ? null : JSON.stringify({ text });
    box = text;
    canTake = true;
    return new BoxDraft<{ text?: string }>(
      {
        read: () => stored,
        write: (draft) => void (stored = draft.text ? JSON.stringify(draft) : null),
      },
      { text },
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

  it("after an undo keeps the other's words stored and out of the box", () => {
    const draft = open("mine");
    stored = JSON.stringify({ text: "mine\ntheirs" });
    draft.save({ text: "mine" }, show);
    expect(box).toBe("mine\ntheirs");
    box = "mine";
    draft.undone(box);
    box = "mine too";
    draft.save({ text: box }, show);
    expect([box, words()]).toEqual(["mine too", "mine too\ntheirs"]);
    box = "";
    draft.save({ text: box }, show);
    expect([box, words().trim()]).toEqual(["", "theirs"]);
  });

  it("empties with a message sent in the other window, down to what was typed since", () => {
    const draft = open("hello");
    stored = null;
    box = "hellox";
    draft.save({ text: box }, show, true);
    expect([box, words()]).toEqual(["x", "x"]);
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
});
