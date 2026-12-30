/**
 * Preferences and drafts that follow the account (lib/account-sync): the account's copy is the
 * truth, this browser's localStorage is its cache, and the first sign-in after the upgrade hands
 * the browser's own values to the account once.
 *
 * - Given an account that holds no preferences and a browser that never handed its own over,
 *   the browser's cached preferences (the background image included) go up and the cache stays.
 * - Given an account that holds preferences, the account wins field by field — a field it does
 *   not hold leaves the cache, which reads as the default — except a field with an edit the
 *   account has not acknowledged, which keeps the cached value and goes up again. The cached
 *   image is fetched only when its id is not the account's, and dropped when the account has
 *   none. A theme id this build does not ship is cached as the account holds it and reads as the
 *   initial theme.
 * - A cached draft key maps to the account's `<kind>:<id>` key and back for every kind, a user
 *   named "session" included; another user's key maps to nothing.
 * - Given a first sign-in, cached drafts the account lacks go up, except form answers (their keys
 *   carry no user), which are dropped; later, a cached draft the account lacks was sent or
 *   deleted elsewhere and is dropped. Either way the account wins a conflict, a pending edit wins over the account, and a
 *   pending removal is not resurrected.
 * - Signed in: an edit is cached at once and reaches the account after the debounce; one whose
 *   send failed stays pending across a reload and wins over the account's older value at the next
 *   sign-in.
 * - New chat is one draft for every device, played against the server's own rule. Words typed there
 *   on two devices, in either order, both stay when one of them sends: the account keeps the
 *   other's, and the sender's wait in its browser, across a reload, until those are gone. Words that
 *   were read here may be written over, but not those the other device has typed since; opening the
 *   page alone takes no words over. A sent message is taken out of the account, also when an answer
 *   was lost. All tabs of a browser count as one device, but words a tab read while newer ones were
 *   typed in another were shown in neither, so they stay.
 * - Given two windows of one browser, which share the cache and its list of unsent edits: what is
 *   typed, sent or chosen in one while the other still waits for the account's answer stays as it
 *   is and goes up once, whether or not it went up before that answer came, and also when it is
 *   back to what it was before. Two windows that both ask on a first sign-in hand the browser's
 *   own drafts and preferences over, and neither drops them. A window whose edits arrived takes
 *   only those off the list, not the other's and not what was typed since.
 * - At sign-in the server's imported theme packs are cached beside the preferences, so the
 *   account's choice of one reads as that pack; a read that fails leaves the last list cached.
 */
import { INITIAL_THEME_ID } from "@prismshadow/penguin-kit/themes";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  newChatWrites,
  parseDraftsPatch,
} from "@prismshadow/penguin-library-workspace/user-drafts";
import { syncedStorage, writeCached } from "../src/lib/account-sync/cache";
import { accountKeyOf, cacheKeyOf, planDrafts } from "../src/lib/account-sync/drafts";
import { BACKGROUND_IMAGE_ID_KEY, planPrefs } from "../src/lib/account-sync/prefs";
import {
  DRAFT_FLUSH_MS,
  KEPT_RETRY_MS,
  PREF_FLUSH_MS,
  PREFS_IMPORTED_KEY,
  draftsImportedKey,
  flushAccountSync,
  startAccountSync,
  stopAccountSync,
  syncPendingKey,
} from "../src/lib/account-sync/sync";
import { resetReadStores } from "../src/lib/read-store";
import { readThemePrefs } from "../src/state/theme-prefs";
import { apiError, json, stubFetch } from "./helpers/fetch";
import type { FetchRequest } from "./helpers/fetch";
import { memoryStorage, stubLocalStorage } from "./helpers/storage";

const IMAGE = "data:image/png;base64,AAAA";

describe("reading the account's preferences into the cache", () => {
  const cached = () =>
    memoryStorage({
      "penguin.themeId": "geek",
      "penguin.lang": "en",
      "penguin.toolAliases": "0",
      "penguin.background.settings": '{"transparency":40,"mode":"tile","position":"left top"}',
      "penguin.background.image": IMAGE,
    });

  it("hands an account that holds none the browser's own, once, leaving the cache as it is", () => {
    const plan = planPrefs({ lastProjectId: "p" }, cached(), {
      importing: true,
      pending: new Set(),
    });
    expect(plan.cache).toEqual([]);
    expect(plan.upload.sort()).toEqual(
      ["background", "backgroundImage", "lang", "themeId", "toolAliases"].sort(),
    );
    expect(plan.image).toBe("upload");
  });

  it("lets the account win field by field, except where an edit is still pending", () => {
    const plan = planPrefs(
      { themeId: "modern", lang: "zh", toolAliases: true, backgroundImageId: "img-2" },
      cached(),
      { importing: true, pending: new Set(["lang"]) },
    );
    expect(plan.cache).toEqual([
      ["penguin.themeId", "modern"],
      ["penguin.toolAliases", "1"],
      // Not held by the account: the default.
      ["penguin.background.settings", null],
    ]);
    expect(plan.upload).toEqual(["lang"]);
    expect(plan.image).toBe("fetch");
  });

  it("restores the account's reasoning mode independently from its theme and uploads a pending local edit", () => {
    const store = memoryStorage({
      "penguin.activityDisplayMode": "expanded",
      "penguin.themeId": "geek",
    });
    const account = { activityDisplayMode: "compact" as const, themeId: "modern" };
    const restored = planPrefs(account, store, { importing: false, pending: new Set() });
    expect(restored.cache).toContainEqual(["penguin.activityDisplayMode", "compact"]);
    expect(restored.cache).toContainEqual(["penguin.themeId", "modern"]);
    const pending = planPrefs(account, store, {
      importing: false,
      pending: new Set(["activityDisplayMode"]),
    });
    expect(pending.cache).not.toContainEqual(["penguin.activityDisplayMode", "compact"]);
    expect(pending.upload).toEqual(["activityDisplayMode"]);
  });

  it("caches a theme this build does not ship as the account holds it, and paints the initial theme", () => {
    // A pack another build of the server imported, or one since removed: the account's choice is
    // cached as it is, so it survives this browser, and reading it falls back without a write.
    const storage = cached();
    const plan = planPrefs({ themeId: "sakura" }, storage, {
      importing: false,
      pending: new Set(),
    });
    expect(plan.cache).toContainEqual(["penguin.themeId", "sakura"]);
    for (const [key, value] of plan.cache) {
      if (value === null) storage.removeItem(key);
      else storage.setItem(key, value);
    }
    expect(readThemePrefs(storage).themeId).toBe(INITIAL_THEME_ID);
    expect(storage.getItem("penguin.themeId")).toBe("sakura");
  });

  it("fetches the image only when it is not the cached one, and drops it when the account has none", () => {
    const same = cached();
    same.setItem(BACKGROUND_IMAGE_ID_KEY, "img-1");
    const options = { importing: false, pending: new Set<string>() };
    expect(planPrefs({ backgroundImageId: "img-1" }, same, options).image).toBe("keep");
    expect(planPrefs({ themeId: "geek" }, same, options).image).toBe("drop");
  });
});

describe("the account's draft keys", () => {
  it("maps every kind of cached draft to the account's key and back", () => {
    const pairs: Array<[cache: string, account: string]> = [
      ["penguin.chatDraft.ann.ann-default_project", "chat:ann-default_project"],
      ["penguin.chatDraft.session.ann.session-1", "session:session-1"],
      ["penguin.chatDrafts.ann.ann-default_project", "parked:ann-default_project"],
      ["penguin.channelDraft.ann.p.acme.general", "channel:p.acme.general"],
      ["penguin.orgCreateDraft.ann.p", "org:p"],
      ["penguin.a2uiDraft.session-1:block-9", "a2ui:session-1:block-9"],
    ];
    for (const [cacheKey, accountKey] of pairs) {
      expect(accountKeyOf(cacheKey, "ann")).toBe(accountKey);
      expect(cacheKeyOf(accountKey, "ann")).toBe(cacheKey);
    }
    // A user named "session": a Session's composer and a Project's draft stay apart.
    expect(accountKeyOf("penguin.chatDraft.session.session.session-1", "session")).toBe(
      "session:session-1",
    );
    expect(accountKeyOf("penguin.chatDraft.session.p", "session")).toBe("chat:p");
    expect(accountKeyOf("penguin.chatDraft.bob.p", "ann")).toBeNull();
    expect(accountKeyOf("penguin.theme", "ann")).toBeNull();
    expect(cacheKeyOf("notes:x", "ann")).toBeNull();
  });
});

describe("reading the account's drafts into the cache", () => {
  const cached = new Map([
    ["penguin.chatDraft.ann.p", '{"text":"typed here"}'],
    ["penguin.chatDraft.session.ann.s-1", '{"text":"local reply"}'],
    ["penguin.a2uiDraft.s-1:b", '{"v":1,"at":1,"state":{}}'],
    ["penguin.chatDraft.bob.p", '{"text":"bob\'s"}'],
  ]);

  it("on a first sign-in, hands the account the drafts it lacks and takes the ones it has", () => {
    const plan = planDrafts(
      { "session:s-1": { text: "account reply" }, "session:s-2": { text: "from elsewhere" } },
      cached,
      { userId: "ann", importing: true, pending: new Set() },
    );
    expect(plan.upload).toEqual(["chat:p"]);
    expect(plan.cache).toEqual([
      ["penguin.chatDraft.session.ann.s-1", '{"text":"account reply"}'],
      ["penguin.a2uiDraft.s-1:b", null],
      ["penguin.chatDraft.session.ann.s-2", '{"text":"from elsewhere"}'],
    ]);
  });

  it("afterwards drops what the account lacks, keeps a pending edit, and does not resurrect a pending removal", () => {
    const plan = planDrafts(
      { "session:s-1": { text: "account reply" }, "session:s-3": { text: "deleted here" } },
      cached,
      { userId: "ann", importing: false, pending: new Set(["session:s-1", "session:s-3"]) },
    );
    expect(plan.cache).toEqual([
      ["penguin.chatDraft.ann.p", null],
      ["penguin.a2uiDraft.s-1:b", null],
    ]);
    expect(plan.upload.sort()).toEqual(["session:s-1", "session:s-3"]);
  });
});

describe("carrying edits to the account", () => {
  afterEach(() => {
    stopAccountSync();
    vi.useRealTimers();
  });

  it("sends an edit after the debounce, and keeps a failed one pending until the next sign-in wins it", async () => {
    vi.useFakeTimers();
    const store = stubLocalStorage(memoryStorage({ [PREFS_IMPORTED_KEY]: "1" }));
    let prefs: Record<string, unknown> = { lang: "zh" };
    let down = false;
    const fetch = stubFetch((req) => {
      if (req.path === "/api/me/drafts") return json({ drafts: {} });
      if (req.path !== "/api/me/prefs") return apiError(404, "not_found");
      if (req.method === "GET") return json({ prefs });
      if (down) return apiError(503, "unavailable");
      prefs = { ...prefs, ...(req.body as object) };
      return json({ prefs });
    });

    await startAccountSync("ann");
    expect(store.getItem("penguin.lang")).toBe("zh");

    writeCached("penguin.lang", "en");
    expect(fetch.requests.filter((r) => r.method === "PUT")).toEqual([]);
    await vi.advanceTimersByTimeAsync(PREF_FLUSH_MS);
    expect(prefs.lang).toBe("en");

    down = true;
    writeCached("penguin.themeId", "geek");
    await flushAccountSync();
    expect(prefs.themeId).toBeUndefined();
    expect(JSON.parse(store.getItem(syncPendingKey("ann"))!)).toEqual({
      prefs: ["themeId"],
      drafts: [],
    });

    // A reload: the account still holds its older value, and the pending edit wins.
    stopAccountSync();
    prefs = { ...prefs, themeId: "modern" };
    down = false;
    await startAccountSync("ann");
    expect(store.getItem("penguin.themeId")).toBe("geek");
    await vi.advanceTimersByTimeAsync(0);
    expect(prefs.themeId).toBe("geek");
    expect(store.getItem(syncPendingKey("ann"))).toBeNull();
  });
});

describe("New chat's draft on two devices", () => {
  afterEach(stopAccountSync);

  const KEY = "chat:home";
  const CACHED = "penguin.chatDraft.ann.home";
  const MODEL = { modelRef: { provider: "a", modelId: "m" } };
  /** The account's drafts, as JSON text. */
  let account: Map<string, string>;
  /** What the next PATCH meets: a request that never arrives, or an answer that never does. */
  let fault: "request" | "answer" | null;
  let store: Storage;

  /** The account takes a PATCH by the server's rule. */
  const patch = (body: Record<string, unknown>) => {
    const { writes, kept } = newChatWrites(body, parseDraftsPatch(body), () =>
      [...account].map(([key, valueJson]) => ({ key, valueJson })),
    );
    for (const { key, valueJson } of writes) {
      if (valueJson === null) account.delete(key);
      else account.set(key, valueJson);
    }
    return { kept };
  };
  const inAccount = () => JSON.parse(account.get(KEY) ?? "{}").text;
  const inBrowser = () => JSON.parse(store.getItem(CACHED) ?? "{}").text;

  /** This device signed in, and the other one with the words it has typed. */
  const signIn = async (words?: string) => {
    account = new Map();
    fault = null;
    if (words !== undefined) elsewhere(words);
    store = stubLocalStorage(memoryStorage({ [PREFS_IMPORTED_KEY]: "1" }));
    stubFetch((req) => {
      if (req.path === "/api/me/prefs") return json({ prefs: {} });
      if (req.path !== "/api/me/drafts") return apiError(404, "not_found");
      if (req.method === "GET") {
        const drafts = [...account].map(([key, value]) => [key, JSON.parse(value)]);
        return json({ drafts: Object.fromEntries(drafts) });
      }
      if (fault === "request") return apiError(503, "unavailable");
      const answer = patch(req.body as Record<string, unknown>);
      return fault === "answer" ? apiError(503, "unavailable") : json(answer);
    });
    await startAccountSync("ann");
  };
  const write = async (draft: object) => {
    syncedStorage.setItem(CACHED, JSON.stringify(draft));
    await flushAccountSync();
  };
  const type = (text: string) => write({ text, ...MODEL });
  /** What New chat leaves behind when its message is sent. */
  const send = () => write(MODEL);
  /** The other device types, or sends; what it had read is of no matter here. */
  const elsewhere = (text: string) => {
    const { rev } = JSON.parse(account.get(KEY) ?? "{}");
    patch({ drafts: { [KEY]: { text } }, browser: "other", read: { [KEY]: rev } });
  };
  const reload = async () => {
    stopAccountSync();
    await startAccountSync("ann");
    await flushAccountSync();
  };

  it("keeps the other device's words when they were saved last", async () => {
    await signIn();
    await type("first asks the pilot");
    elsewhere("other counts the ropes");
    await send();
    expect(inAccount()).toBe("other counts the ropes");
    await reload();
    expect(inBrowser()).toBe("other counts the ropes");
  });

  it("keeps the other device's words when they were saved first, and this one's in its browser", async () => {
    vi.useFakeTimers();
    await signIn();
    elsewhere("other counts the ropes");
    await type("first asks the pilot");
    await reload();
    expect(inAccount()).toBe("other counts the ropes");
    expect(inBrowser()).toBe("first asks the pilot");

    elsewhere("");
    await vi.advanceTimersByTimeAsync(KEPT_RETRY_MS);
    expect(inAccount()).toBe("first asks the pilot");
    expect(store.getItem(syncPendingKey("ann"))).toBeNull();
    vi.useRealTimers();
  });

  it("writes over the other device's words that were read here, but not over newer ones", async () => {
    await signIn("left on the laptop");
    expect(inBrowser()).toBe("left on the laptop");
    elsewhere("left on the laptop, and more");
    await type("typed here instead");
    expect(inAccount()).toBe("left on the laptop, and more");
    expect(inBrowser()).toBe("typed here instead");

    await signIn("left on the laptop");
    await type("typed here instead");
    expect(inAccount()).toBe("typed here instead");
    await send();
    expect(inAccount()).toBeUndefined();
  });

  it("lets a device write on when another one only opened the page", async () => {
    await signIn();
    await type("half");
    const { browser } = JSON.parse(account.get(KEY)!);
    elsewhere("half");
    expect(JSON.parse(account.get(KEY)!).browser).toBe(browser);
    await type("half a sentence");
    expect(inAccount()).toBe("half a sentence");
  });

  /**
   * Another tab of this browser: its own copy of the module over the same storage. `meanwhile`
   * happens after it asked the account and before it has the answer.
   */
  const openTab = async (meanwhile = () => {}) => {
    vi.resetModules();
    const cache = await import("../src/lib/account-sync/cache");
    const sync = await import("../src/lib/account-sync/sync");
    const opened = sync.startAccountSync("ann");
    meanwhile();
    await opened;
    return {
      write: async (draft: object) => {
        cache.syncedStorage.setItem(CACHED, JSON.stringify(draft));
        await sync.flushAccountSync();
      },
      stop: sync.stopAccountSync,
    };
  };

  it("counts the browser's tabs as one device", async () => {
    await signIn();
    const tab = await openTab();
    await type("hello");
    await tab.write({ text: "hello world" });
    expect(inAccount()).toBe("hello world");
    await type("hello again");
    await tab.write(MODEL);
    expect(inAccount()).toBeUndefined();
    tab.stop();
  });

  it("keeps the other device's words when a tab reads them while another is typed in", async () => {
    await signIn();
    await type("first asks");
    elsewhere("other counts the ropes");
    const typed = JSON.stringify({ text: "first asks the pilot", ...MODEL });
    const tab = await openTab(() => syncedStorage.setItem(CACHED, typed));
    await flushAccountSync();
    expect(inAccount()).toBe("other counts the ropes");
    expect(store.getItem(CACHED)).toBe(typed);
    tab.stop();
  });

  it("keeps the other device's words in a window that has not read them, though another has", async () => {
    await signIn();
    await type("hello");
    elsewhere("hello from the phone");
    const tab = await openTab();
    expect(inBrowser()).toBe("hello from the phone");
    await type("hello!");
    expect(inAccount()).toBe("hello from the phone");
    expect(inBrowser()).toBe("hello!");
    await tab.write({ text: "hello from the phone, read" });
    expect(inAccount()).toBe("hello from the phone, read");
    tab.stop();
  });

  it("takes a sent message out of the account whatever the network did", async () => {
    await signIn();
    fault = "answer";
    await type("asks the pilot");
    fault = "request";
    await type("asks the pilot today");
    await send();
    expect(inAccount()).toBe("asks the pilot");
    fault = null;
    await reload();
    expect(inAccount()).toBeUndefined();
  });
});

describe("two windows of one browser", () => {
  const DRAFT = "penguin.chatDraft.ann.p";
  const OTHER = "penguin.chatDraft.session.ann.s-1";
  const SENT = "penguin.chatDraft.session.ann.s-2";
  const PICKED = "data:image/png;base64,BBBB";
  const text = (value: string) => JSON.stringify({ text: value });

  /** One more window: the same storage and server, its own copy of the modules. */
  async function openWindow() {
    vi.resetModules();
    const cache = await import("../src/lib/account-sync/cache");
    const sync = await import("../src/lib/account-sync/sync");
    windows.push(sync);
    return { ...cache, ...sync };
  }
  const windows: Array<{ stopAccountSync: () => void }> = [];

  /**
   * An account over the fake wire. `hold` keeps back the answers to later requests that begin
   * so ("GET /api/me/"), as the account stood when asked, until the returned function is called.
   */
  function account(held: { prefs?: Record<string, unknown>; drafts?: Record<string, unknown> }) {
    const prefs = { ...held.prefs };
    const drafts = { ...held.drafts };
    let holding: { request: string; until: Promise<void> } | null = null;
    const answerTo = (req: FetchRequest): Response => {
      if (req.path === "/api/me/background-image") {
        return json({ image: IMAGE, imageId: prefs.backgroundImageId });
      }
      if (req.path !== "/api/me/prefs" && req.path !== "/api/me/drafts") {
        return apiError(404, "not_found");
      }
      const store = req.path === "/api/me/prefs" ? prefs : drafts;
      if (req.method !== "GET") {
        const body = req.body as { drafts?: object };
        Object.assign(store, body.drafts ?? body);
      }
      return json(store === prefs ? { prefs } : { drafts, kept: [] });
    };
    const { requests } = stubFetch(async (req) => {
      const answer = answerTo(req);
      if (holding !== null && `${req.method} ${req.path}`.startsWith(holding.request)) {
        await holding.until;
      }
      return answer;
    });
    return {
      requests,
      prefs,
      drafts,
      hold(request: string): () => void {
        let release = (): void => {};
        holding = { request, until: new Promise((resolve) => (release = resolve)) };
        return () => {
          holding = null;
          release();
        };
      },
    };
  }

  const pending = (store: Storage): unknown =>
    JSON.parse(store.getItem(syncPendingKey("ann")) ?? "null");
  const signedInBefore = { [PREFS_IMPORTED_KEY]: "1", [draftsImportedKey("ann")]: "1" };

  afterEach(() => {
    for (const w of windows.splice(0)) w.stopAccountSync();
    vi.useRealTimers();
  });

  it.each([
    ["before its edits are sent", 0],
    ["after its edits were sent", DRAFT_FLUSH_MS],
  ])("keeps one window's edits when the other's answer comes %s", async (_when, wait) => {
    vi.useFakeTimers();
    const store = stubLocalStorage(memoryStorage(signedInBefore));
    const server = account({
      prefs: { themeId: "modern" },
      drafts: { "session:s-1": { text: "older" }, "session:s-2": { text: "a message" } },
    });
    const first = await openWindow();
    await first.startAccountSync("ann");

    const second = await openWindow();
    const answer = server.hold("GET /api/me/");
    const opened = second.startAccountSync("ann");
    first.syncedStorage.setItem(DRAFT, text("hello"));
    first.syncedStorage.setItem(OTHER, text("newer"));
    first.syncedStorage.removeItem(SENT);
    first.writeCached("penguin.themeId", "geek");
    first.writeCached("penguin.background.image", PICKED);
    await vi.advanceTimersByTimeAsync(wait);
    answer();
    await opened;
    expect(store.getItem(DRAFT)).toBe(text("hello"));
    expect(store.getItem(OTHER)).toBe(text("newer"));
    expect(store.getItem(SENT)).toBeNull();
    expect(store.getItem("penguin.themeId")).toBe("geek");
    expect(store.getItem("penguin.background.image")).toBe(PICKED);

    await vi.advanceTimersByTimeAsync(DRAFT_FLUSH_MS);
    expect(server.drafts).toEqual({
      "chat:p": { text: "hello" },
      "session:s-1": { text: "newer" },
      "session:s-2": null,
    });
    expect(server.prefs.themeId).toBe("geek");
    expect(pending(store)).toBeNull();
    // Each edit went up once, from the window it was made in.
    const sent = server.requests.filter((r) => r.method !== "GET").map((r) => r.path);
    expect(sent).toEqual(["/api/me/prefs", "/api/me/background-image", "/api/me/drafts"]);
  });

  it("keeps an edit that is back to what it was when the other window asked", async () => {
    vi.useFakeTimers();
    const store = stubLocalStorage(memoryStorage(signedInBefore));
    const server = account({ prefs: { themeId: "modern" } });
    const first = await openWindow();
    await first.startAccountSync("ann");

    Object.assign(server.prefs, { themeId: "geek" });
    Object.assign(server.drafts, { "chat:p": { text: "hello" } });
    const second = await openWindow();
    const answer = server.hold("GET /api/me/");
    const opened = second.startAccountSync("ann");
    first.syncedStorage.setItem(DRAFT, text("hello"));
    first.syncedStorage.removeItem(DRAFT);
    first.writeCached("penguin.themeId", "geek");
    first.writeCached("penguin.themeId", "modern");
    answer();
    await opened;
    expect(store.getItem(DRAFT)).toBeNull();
    expect(store.getItem("penguin.themeId")).toBe("modern");

    await vi.advanceTimersByTimeAsync(DRAFT_FLUSH_MS);
    expect(server.drafts).toEqual({ "chat:p": null });
    expect(server.prefs.themeId).toBe("modern");
  });

  it.each([
    ["at the same time", 0],
    ["after the first has handed them over", PREF_FLUSH_MS],
  ])(
    "keeps the browser's own values when two windows sign in first, answered %s",
    async (_, wait) => {
      vi.useFakeTimers();
      const store = stubLocalStorage(
        memoryStorage({ [DRAFT]: text("from before"), "penguin.themeId": "geek" }),
      );
      const server = account({});
      const opening: Array<[answer: () => void, opened: Promise<boolean>]> = [];
      for (const w of [await openWindow(), await openWindow()]) {
        const answer = server.hold("GET /api/me/");
        opening.push([answer, w.startAccountSync("ann")]);
        await vi.advanceTimersByTimeAsync(0);
      }
      for (const [answer] of opening) {
        answer();
        await vi.advanceTimersByTimeAsync(wait);
      }
      await Promise.all(opening.map(([, opened]) => opened));
      await vi.advanceTimersByTimeAsync(DRAFT_FLUSH_MS);
      expect(store.getItem(DRAFT)).toBe(text("from before"));
      expect(store.getItem("penguin.themeId")).toBe("geek");
      expect(server.drafts).toEqual({ "chat:p": { text: "from before" } });
      expect(server.prefs).toEqual({ themeId: "geek" });
    },
  );

  it.each([
    ["picked and sent", [PICKED], true],
    ["picked and removed again", [PICKED, null], false],
  ])(
    "keeps and shows a background image %s in one while the other fetches the account's",
    async (_, picks, sent) => {
      const store = stubLocalStorage(memoryStorage(signedInBefore));
      const server = account({});
      const first = await openWindow();
      await first.startAccountSync("ann");

      server.prefs.backgroundImageId = "img-2";
      const second = await openWindow();
      let shown: string | null = "nothing yet";
      const answer = server.hold("GET /api/me/background-image");
      const opened = second.startAccountSync("ann");
      await vi.waitFor(() => expect(server.requests.at(-1)?.path).toBe("/api/me/background-image"));
      second.subscribeAccountApplied(() => (shown = store.getItem("penguin.background.image")));
      for (const image of picks) first.writeCached("penguin.background.image", image);
      if (sent) await first.flushAccountSync();
      answer();
      await opened;
      const kept = picks.at(-1) ?? null;
      expect(store.getItem("penguin.background.image")).toBe(kept);
      expect(shown).toBe(kept);
    },
  );

  it.each([
    ["words", DRAFT, text("hello"), text("hello world")],
    ["theme", "penguin.themeId", "geek", "console"],
  ])("keeps one window's %s while the other's older ones were on their way", async (...edit) => {
    const [, key, older, newer] = edit;
    vi.useFakeTimers();
    const store = stubLocalStorage(memoryStorage(signedInBefore));
    const server = account({ prefs: { themeId: "modern" } });
    const first = await openWindow();
    await first.startAccountSync("ann");
    const second = await openWindow();
    await second.startAccountSync("ann");

    const answer = server.hold("P");
    first.writeCached(key, older);
    const sent = first.flushAccountSync();
    await vi.advanceTimersByTimeAsync(0);
    second.writeCached(key, newer);
    second.stopAccountSync();
    answer();
    await sent;

    await (await openWindow()).startAccountSync("ann");
    expect(store.getItem(key)).toBe(newer);
    await vi.advanceTimersByTimeAsync(DRAFT_FLUSH_MS);
    expect(server.drafts["chat:p"] ?? server.prefs.themeId).toEqual(
      key === DRAFT ? { text: "hello world" } : newer,
    );
    expect(pending(store)).toBeNull();
  });

  it("takes only its own edits off the list of unsent ones", async () => {
    vi.useFakeTimers();
    const store = stubLocalStorage(memoryStorage(signedInBefore));
    const server = account({});
    const first = await openWindow();
    await first.startAccountSync("ann");
    const second = await openWindow();
    await second.startAccountSync("ann");

    first.syncedStorage.setItem(DRAFT, text("hello"));
    first.writeCached("penguin.themeId", "geek");
    second.syncedStorage.setItem(OTHER, text("rep"));
    const unsent = { prefs: ["themeId"], drafts: ["chat:p", "session:s-1"] };
    expect(pending(store)).toEqual(unsent);

    // Typed on while its text is on the way: still unsent.
    const answer = server.hold("PATCH");
    const sent = second.flushAccountSync();
    await vi.advanceTimersByTimeAsync(0);
    second.syncedStorage.setItem(OTHER, text("reply"));
    answer();
    await sent;
    expect(pending(store)).toEqual(unsent);
    await second.flushAccountSync();
    expect(pending(store)).toEqual({ prefs: ["themeId"], drafts: ["chat:p"] });

    // The first window closes before it sent: the next one to open keeps the text.
    first.stopAccountSync();
    await (await openWindow()).startAccountSync("ann");
    expect(store.getItem(DRAFT)).toBe(text("hello"));
    expect(store.getItem("penguin.themeId")).toBe("geek");
  });
});

describe("the server's theme packs at sign-in", () => {
  afterEach(() => {
    stopAccountSync();
    resetReadStores();
  });

  const PAPER = {
    id: "paper",
    names: { zh: "纸页", en: "Paper" },
    version: "1.0.0",
    api: 1,
    base: "modern",
    modes: ["light", "dark"],
    swatches: {
      light: { canvas: "#f6f1e7", ink: "#2b2521", accent: "#2b2521" },
      dark: { canvas: "#1c1a17", ink: "#ece4d6", accent: "#ece4d6" },
    },
    accent: { own: { light: "#2b2521", dark: "#ece4d6" }, presets: [] },
    fonts: { sans: "MiSans", ui: "MiSans", mono: "MiSans", cjk: "MiSans", display: "MiSans" },
    href: "/api/themes/paper/files/index.css?v=5e1f0c2a",
    v: "5e1f0c2a",
  };

  it("caches the list beside the account's choice, and keeps the last list when a read fails", async () => {
    const store = stubLocalStorage(memoryStorage({ [PREFS_IMPORTED_KEY]: "1" }));
    let down = false;
    stubFetch((req) => {
      if (req.path === "/api/me/prefs") return json({ prefs: { themeId: "paper" } });
      if (req.path === "/api/me/drafts") return json({ drafts: {} });
      if (req.path === "/api/themes")
        return down ? apiError(503, "unavailable") : json({ themes: [PAPER] });
      return apiError(404, "not_found");
    });

    await startAccountSync("ann");
    expect(JSON.parse(store.getItem("penguin.themePacks")!)).toEqual([PAPER]);
    expect(readThemePrefs(store).themeId).toBe("paper");

    // The next page load, with the server's list out of reach.
    stopAccountSync();
    resetReadStores();
    down = true;
    await startAccountSync("ann");
    expect(JSON.parse(store.getItem("penguin.themePacks")!)).toEqual([PAPER]);
    expect(readThemePrefs(store).themeId).toBe("paper");
  });
});
