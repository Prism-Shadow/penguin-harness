/**
 * Which Sessions the user has read (lib/session-seen.ts): a per-Project marker per Session in
 * localStorage, against which a row's last activity reads as unread or not.
 *
 * - Activity after a Session's marker is unread; at or before it, read.
 * - A Session with no marker falls back to the Project's seed, so conversations that existed
 *   before this browser first looked do not all start unread; with no seed, all are unread.
 * - An unparseable activity stamp never raises an alert.
 * - Marking a Session seen stamps the later of the wall clock and its last activity (a lagging
 *   local clock still marks it read), leaves other markers alone, and returns the same state
 *   when nothing changes.
 * - Forgetting a Session drops its marker, or returns the state unchanged when it had none.
 * - Markers survive a serialize/parse cycle; junk parses to nothing remembered, malformed
 *   markers are dropped, and the stored markers are capped, evicting the least recently seen.
 * - The first look at a Project seeds it, before any Session is opened: what ran before is read, a
 *   reply after it is unread and stays so when another Session is opened, in the next visit too.
 *   A stored seed is kept. Without storage, or with one that refuses, the same holds for the visit.
 * - Marking a conversation that is read already keeps the later time. (That nothing is drawn for it:
 *   sessions-one-render.test.ts.)
 * - Notes are scoped per Project, need a Project, and a deleted Session's marker is pruned.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  forgetSession,
  forgetSessionSeen,
  isSessionUnread,
  markSessionSeen,
  noteProjectSeen,
  noteSessionSeen,
  parseSessionSeen,
  resetSessionSeenCache,
  serializeSessionSeen,
  sessionSeenKey,
  sessionSeenOf,
  type SessionSeenState,
} from "../src/lib/session-seen";

import { memoryStorage } from "./helpers/storage";

const AT = (iso: string) => Date.parse(iso);
// Fixtures sit safely in the past: noteSessionSeen seeds from the real clock, so a "future"
// fixture would read as activity newer than the seed and flip these expectations.
const T0 = "2020-01-01T10:00:00.000Z";
const T1 = "2020-01-01T11:00:00.000Z";
const T2 = "2020-01-01T12:00:00.000Z";

const state = (seededAt: number, seen: Record<string, number> = {}): SessionSeenState => ({
  seededAt,
  seen: new Map(Object.entries(seen)),
});

describe("isSessionUnread", () => {
  it("treats activity after the marker as unread and activity before it as read", () => {
    const s = state(0, { a: AT(T1) });
    expect(isSessionUnread(s, "a", T2)).toBe(true);
    expect(isSessionUnread(s, "a", T0)).toBe(false);
    // Exactly the moment it was seen: read, not unread (the user was there for it).
    expect(isSessionUnread(s, "a", T1)).toBe(false);
  });

  it("falls back to the seed so pre-existing conversations do not all start unread", () => {
    const seeded = state(AT(T1));
    expect(isSessionUnread(seeded, "never-opened", T0)).toBe(false);
    // ...but anything that runs AFTER the seed is genuinely new and does flag.
    expect(isSessionUnread(seeded, "never-opened", T2)).toBe(true);
  });

  it("flags everything as unread only when nothing has ever been seeded", () => {
    expect(isSessionUnread(state(0), "a", T0)).toBe(true);
  });

  it("never invents an alert from an unparseable timestamp", () => {
    expect(isSessionUnread(state(0), "a", "not-a-date")).toBe(false);
  });
});

describe("markSessionSeen", () => {
  it("stamps the wall clock when it is ahead of the Session's last activity", () => {
    const next = markSessionSeen(state(1), "a", T0, AT(T2));
    expect(next.seen.get("a")).toBe(AT(T2));
  });

  it("stamps lastActiveAt when the local clock lags the server, so opening always marks read", () => {
    // Browser clock an hour behind: a naive Date.now() marker would leave the row stuck unread.
    const next = markSessionSeen(state(1), "a", T2, AT(T1));
    expect(next.seen.get("a")).toBe(AT(T2));
    expect(isSessionUnread(next, "a", T2)).toBe(false);
  });

  it("returns the same state when nothing changes, so no write and no re-render happen", () => {
    const s = state(1, { a: AT(T2) });
    expect(markSessionSeen(s, "a", T0, AT(T2))).toBe(s);
  });

  it("leaves other Sessions' markers alone", () => {
    const next = markSessionSeen(state(1, { a: AT(T0) }), "b", T1, AT(T1));
    expect(next.seen.get("a")).toBe(AT(T0));
    expect(next.seen.get("b")).toBe(AT(T1));
  });
});

describe("forgetSessionSeen", () => {
  it("drops one marker and returns the input unchanged when there was none", () => {
    const s = state(1, { a: AT(T0), b: AT(T1) });
    expect([...forgetSessionSeen(s, "a").seen.keys()]).toEqual(["b"]);
    expect(forgetSessionSeen(s, "missing")).toBe(s);
  });
});

describe("storage round-trip", () => {
  it("survives a serialize/parse cycle", () => {
    const s = state(AT(T0), { a: AT(T1), b: AT(T2) });
    const back = parseSessionSeen(serializeSessionSeen(s));
    expect(back.seededAt).toBe(AT(T0));
    expect(back.seen.get("a")).toBe(AT(T1));
    expect(back.seen.get("b")).toBe(AT(T2));
  });

  it("degrades to nothing remembered on junk, rather than throwing into a render", () => {
    for (const junk of ["", "{", "null", "[]", '"nope"']) {
      const back = parseSessionSeen(junk);
      expect(back.seededAt).toBe(0);
      expect(back.seen.size).toBe(0);
    }
  });

  it("keeps well-formed markers and drops malformed ones", () => {
    const back = parseSessionSeen(
      JSON.stringify({ seededAt: "nope", seen: { a: AT(T1), b: "later", c: null } }),
    );
    expect(back.seededAt).toBe(0);
    expect([...back.seen.keys()]).toEqual(["a"]);
  });

  it("caps stored markers, evicting the least recently seen", () => {
    const seen: Record<string, number> = {};
    for (let i = 0; i < 600; i++) seen[`s${i}`] = i;
    const written = parseSessionSeen(serializeSessionSeen(state(1, seen)));
    expect(written.seen.size).toBe(500);
    expect(written.seen.has("s599")).toBe(true); // Most recent kept.
    expect(written.seen.has("s0")).toBe(false); // Oldest evicted.
  });
});

describe("the first look at a Project", () => {
  beforeEach(() => {
    resetSessionSeenCache();
    vi.useFakeTimers({ now: AT(T1) });
  });
  afterEach(() => vi.useRealTimers());

  const refusing = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("blocked");
    },
  };

  for (const [name, storage] of [
    ["a storage", memoryStorage()],
    ["a storage that refuses", refusing],
    ["no storage", undefined],
  ] as const)
    it(`marks nothing that ran before, and each later reply by itself, with ${name}`, () => {
      noteProjectSeen("proj", storage);
      const unread = (id: string, at: string) =>
        isSessionUnread(sessionSeenOf("proj", storage), id, at);
      expect(unread("old", T0)).toBe(false);
      // A reply while the list is still on its way.
      expect(unread("new", T2)).toBe(true);
      vi.setSystemTime(AT(T2) + 1000);
      noteSessionSeen("proj", "old", T0, storage);
      expect(unread("new", T2)).toBe(true);
      noteSessionSeen("proj", "new", T2, storage);
      expect(unread("new", T2)).toBe(false);
    });

  it("is remembered though no Session was opened", () => {
    const storage = memoryStorage();
    noteProjectSeen("proj", storage);
    resetSessionSeenCache();
    vi.setSystemTime(AT(T2) + 1000);
    noteProjectSeen("proj", storage);
    expect(isSessionUnread(sessionSeenOf("proj", storage), "new", T2)).toBe(true);
    expect(isSessionUnread(sessionSeenOf("proj", storage), "old", T0)).toBe(false);
  });

  it("keeps the markers of a Project that was stored without a seed", () => {
    const storage = memoryStorage();
    storage.setItem(sessionSeenKey("proj"), JSON.stringify({ seen: { a: AT(T0) } }));
    noteProjectSeen("proj", storage);
    const stored = parseSessionSeen(storage.getItem(sessionSeenKey("proj")));
    expect(stored).toEqual(state(AT(T1), { a: AT(T0) }));
  });

  it("needs a Project", () => {
    expect(() => noteProjectSeen(null, memoryStorage())).not.toThrow();
  });
});

describe("noteSessionSeen", () => {
  beforeEach(resetSessionSeenCache);

  it("seeds on the first write so existing conversations start out read", () => {
    const storage = memoryStorage();
    noteSessionSeen("proj", "a", T1, storage);
    const stored = parseSessionSeen(storage.getItem(sessionSeenKey("proj")));
    expect(stored.seededAt).toBeGreaterThan(0);
    // A different Session that last ran before the seed reads as read.
    expect(isSessionUnread(stored, "other", T0)).toBe(false);
    expect(stored.seen.get("a")).toBeDefined();
  });

  it("scopes markers per Project", () => {
    const storage = memoryStorage();
    noteSessionSeen("one", "a", T1, storage);
    expect(storage.getItem(sessionSeenKey("one"))).not.toBeNull();
    expect(storage.getItem(sessionSeenKey("two"))).toBeNull();
  });

  it("is a no-op without a Project", () => {
    const storage = memoryStorage();
    noteSessionSeen(null, "a", T1, storage);
    expect(storage.getItem(sessionSeenKey("proj"))).toBeNull();
  });

  it("keeps what another window has read meanwhile", () => {
    const storage = memoryStorage();
    noteSessionSeen("proj", "a", T1, storage);
    const theirs = markSessionSeen(
      parseSessionSeen(storage.getItem(sessionSeenKey("proj"))),
      "b",
      T1,
    );
    storage.setItem(sessionSeenKey("proj"), serializeSessionSeen(theirs));
    noteSessionSeen("proj", "c", T1, storage);
    const stored = parseSessionSeen(storage.getItem(sessionSeenKey("proj")));
    expect([...stored.seen.keys()].sort()).toEqual(["a", "b", "c"]);
  });

  it("keeps the later time of a conversation that is read already", () => {
    vi.useFakeTimers({ now: AT(T1) });
    const storage = memoryStorage();
    noteSessionSeen("proj", "a", T0, storage);
    vi.setSystemTime(AT(T2));
    noteSessionSeen("proj", "a", T0, storage);
    vi.useRealTimers();
    expect(sessionSeenOf("proj", storage).seen.get("a")).toBe(AT(T2));
    expect(parseSessionSeen(storage.getItem(sessionSeenKey("proj"))).seen.get("a")).toBe(AT(T2));
  });

  it("prunes a deleted Session's marker", () => {
    const storage = memoryStorage();
    noteSessionSeen("proj", "a", T1, storage);
    forgetSession("proj", "a", storage);
    expect(parseSessionSeen(storage.getItem(sessionSeenKey("proj"))).seen.has("a")).toBe(false);
  });
});
