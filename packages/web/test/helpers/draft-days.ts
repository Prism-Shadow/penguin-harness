/**
 * One person's days with drafts, for draft-days.test.ts: New chat and the drafts in the sidebar, in
 * two windows of a browser and on a phone, one device after the other. They type, park, open, send,
 * rub out and delete; pages are reloaded and killed; the server goes away, refuses a message, or
 * accepts one whose answer gets lost.
 *
 * What runs is the app's own: the cached drafts and their sync on every page, each page with an
 * instance of its own (esbuild makes one function of them), and the server's rule for them. Made up
 * are the page around the box, as short as body/draft-view.tsx allows, the browser, and the time: a
 * day passes in some milliseconds, and the same number gives the same day.
 *
 * A message can wait for seconds to be accepted, and its page be closed by then; the next one often
 * says most of its words again, over it or in the emptied box. Every other word is typed once. At
 * rest each word that was not taken away must be on the account once, and each that was, nowhere.
 * After a first message the page goes to its conversation, and the person types on, letter by letter:
 * first in the stand-in that has the keyboard, then in the conversation's box, which is the app's own
 * `useSessionDraft`. It reads the draft at some moment in between, and takes the stand-in over at a
 * later one, in the middle of a word or not. The stand-in's text field (type-ahead.ts) is made up.
 *
 * On every other day New chat's box is as a conversation's: it stays when its message has gone, and
 * leaves nothing when it is empty. On half of those the second window is a tablet: another window
 * on the same box would set much right that it does wrong alone.
 */
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { accountDrafts } from "@prismshadow/penguin-library-workspace/account-drafts";
import type { DraftRows, UserDraftsStore } from "@prismshadow/penguin-library-auth";
import { Rows } from "./draft-rows";

const at = (path: string) => fileURLToPath(new URL(`../../../../${path}`, import.meta.url));

// ---------------------------------------------------------------------------- the app's code

type Page = (...globals: unknown[]) => Record<string, (...args: never[]) => unknown>;

const GLOBALS = [
  "localStorage",
  "document",
  "window",
  "setTimeout",
  "clearTimeout",
  "Date",
  "crypto",
  "Event",
  "net",
];

/** The modules of a page as one function of the browser it runs in. */
export async function buildPage(): Promise<Page> {
  const { build } = createRequire(createRequire(import.meta.url).resolve("vite"))(
    "esbuild",
  ) as typeof import("esbuild");
  const sync = at("packages/web/src/lib/account-sync");
  const chat = at("library/session/src/web/chat");
  const real: Record<string, string> = {
    "@prismshadow/penguin-server/api": `
      export * from ${JSON.stringify(at("library/workspace/src/join-text.ts"))};
      export * from ${JSON.stringify(at("library/workspace/src/drafts.ts"))};`,
    "@prismshadow/penguin-web/internal": `
      export * from "${sync}/cache.ts";
      export { leaveDraft, messageOut } from "${sync}/sync.ts";
      export { joinText } from "@prismshadow/penguin-server/api";
      export { randomHex } from "${at("packages/web/src/lib/random-id.ts")}";
      export { ApiError } from "client";
      export { BoxDraft } from "${sync}/box-draft.ts";
      export { isDraftKnown } from "${sync}/sync.ts";
      export const useAuth = () => ({ user: { userId: "u" } });
      const none = () => {};
      export const DRAFT_SESSION_ID = "new";
      export {
        none as forgetDraftUploads, none as parkDraftUploads, none as forgetSentFiles,
        none as hasDraftUploads, none as isConversationAgent, none as pickDefaultAgent,
        none as keepFiles, none as sessionFilesDraft, none as createStreamModel,
        none as pushMessages, none as api,
      };`,
    client: "export class ApiError extends Error {}",
    endpoints: `
      export const getDrafts = (browser, key) => net("GET", { browser, key });
      export const patchDrafts = (body) => net("PATCH", body);
      export const getSentMessage = (_session, key) => net("SENT", { key });
      export const getPrefs = async () => ({ prefs: {} });`,
    "user-events": "export const subscribeUserEvents = (fn) => net('EVENTS', fn);",
    "theme-packs": "export const readThemePacks = async () => {};",
    prefs: `
      export const BACKGROUND_IMAGE = "", BACKGROUND_IMAGE_ID_KEY = "", BACKGROUND_IMAGE_KEY = "";
      export const SYNCED_PREFS = [], pendingPrefOfKey = () => null;
      export const planPrefs = () => ({ cache: [], upload: [], image: null });`,
    // As much of React as one hook needs that nothing is drawn for.
    react: `
      let now = null;
      const slot = (make) => (now.slots[(now.at += 1)] ??= make());
      const isSame = (a, b) => a !== undefined && a.every((one, i) => Object.is(one, b[i]));
      export const useRef = (current) => slot(() => ({ current }));
      export const useState = (first) => {
        const { again } = now;
        const it = slot(() => ({ value: first }));
        return [it.value, (value) => void ((it.value = value), again())];
      };
      export const useMemo = (make, deps) => {
        const it = slot(() => ({}));
        if (!isSame(it.deps, deps)) Object.assign(it, { value: make(), deps });
        return it.value;
      };
      export const useCallback = (fn, deps) => useMemo(() => fn, deps);
      export const useEffect = (begin, deps) => {
        const it = slot(() => ({}));
        if (isSame(it.deps, deps)) return;
        it.deps = deps;
        now.due.push(() => void (it.end?.(), (it.end = begin())));
      };
      export const mountHook = (hook) => {
        const page = { slots: [], due: [], again: () => draw() };
        const it = { unmount: () => page.slots.forEach(({ end }) => end?.()) };
        const draw = () => {
          now = Object.assign(page, { at: -1 });
          it.now = hook();
          now = null;
          for (const begin of page.due.splice(0)) begin();
        };
        draw();
        return it;
      };`,
    "zustand/react": "export const useStore = () => null;",
  };
  const result = await build({
    stdin: {
      contents: `
        export * from "${chat}/draft-cache.ts";
        export * from "${chat}/draft-sessions.ts";
        export * from "${chat}/new-chat.ts";
        export { afterEdit, sendingMark, notePosted, takeSentFromDraft, textAfterSend } from "${chat}/sent-draft.ts";
        export * from "${sync}/sync.ts";
        export * from "${sync}/cache.ts";
        export { BoxDraft } from "${sync}/box-draft.ts";
        export { randomHex } from "@prismshadow/penguin-web/internal";
        export { HeldDraft } from "${chat}/session-box-draft.ts";
        export { useSessionDraft } from "${chat}/use-session-draft.ts";
        export { mountHook } from "react";`,
      resolveDir: at("packages/web"),
      loader: "ts",
    },
    bundle: true,
    write: false,
    format: "iife",
    globalName: "page",
    logLevel: "error",
    plugins: [
      {
        name: "the page around",
        setup({ onResolve, onLoad }) {
          onResolve({ filter: /.*/ }, ({ path, importer }) => {
            const name = path in real ? path : path.split("/").at(-1)!;
            if (name in real) return { path: name, namespace: "real" };
            if (/type-ahead|session-ui-state|user-message-body/.test(path) && importer !== "")
              return { path, namespace: "none" };
            return null;
          });
          onLoad({ filter: /.*/, namespace: "real" }, ({ path }) => ({
            contents: real[path]!,
            loader: "ts",
            resolveDir: at("packages/web"),
          }));
          onLoad({ filter: /.*/, namespace: "none" }, () => ({
            contents: "module.exports = new Proxy({}, { get: () => () => null });",
          }));
        },
      },
    ],
  });
  const code = `${result.outputFiles![0]!.text}; return page;`;
  return new Function(...GLOBALS, code) as unknown as Page;
}

// ------------------------------------------------------------------------------------- a day

/** Two typed without a space between them, the first of them in a message, are two here. */
const words = (text: string | undefined) =>
  (text ?? "").split(/\s+|(?<=[a-z\d])(?=[uw]\d)/).filter(Boolean);
const PROJECT = "p";
type Browser = Map<string, string>;
interface Draft {
  id?: string;
  text?: string;
  modelRef?: object;
  sending?: Mark;
}
/** Of a message on its way (SendingMark). */
interface Mark {
  sentAt: string;
  text: string;
  key?: string;
}

export interface Faults {
  lost: string[];
  back: string[];
  twice: string[];
  /** Parts of words, which nobody typed. */
  pieces: string[];
  /** The last acts, for whoever looks into it. */
  acts: string;
}

/**
 * What the person does: `t` type a word, `p` New chat (which parks what is written), `n` go to New
 * chat's box, `o` open a parked draft, `s` send, `e` rub out, `d` delete a parked one, `r` reload,
 * `k` the page is killed and opened again, `w` go to another device, `W` at once, whether or not
 * the last words have got there, `R` the server is away for 8 s, `L` for 8 s a save needs longer to
 * get there than a message waits for it, `x` write the last message again with another end, over it
 * while it waits, or in the box it has left, `c` send from New chat or a parked draft and type on over
 * the change to the conversation, `b` go back to the conversation begun last.
 */
export type Act =
  "c" | "b" | "x" | "t" | "p" | "n" | "o" | "s" | "e" | "d" | "r" | "k" | "w" | "W" | "R" | "L";

export async function day(
  page: Page,
  seed: number,
  { acts, kinds, isUsed }: { acts: number; kinds: readonly Act[]; isUsed: boolean },
  say: (...line: unknown[]) => void = () => {},
): Promise<Faults | null> {
  let state = seed * 7919 + 13;
  const chance = () => (state = (state * 48_271) % 2_147_483_647) / 2_147_483_647;
  const pick = <T>(list: readonly T[]): T => list[Math.floor(chance() * list.length)]!;

  // Time: everything waits in one list, and nothing else makes it pass.
  let now = 1.8e12;
  let count = 0;
  const due: { time: number; id: number; run: () => void }[] = [];
  const after = (ms: number, run: () => void) => {
    due.push({ time: now + ms, id: (count += 1), run });
    return count;
  };
  const cancel = (id: number) => {
    const index = due.findIndex((entry) => entry.id === id);
    if (index >= 0) due.splice(index, 1);
  };
  const settle = async () => {
    for (let i = 0; i < 60; i += 1) await null;
  };
  const pass = async (ms: number) => {
    const end = now + ms;
    await settle();
    for (;;) {
      const next = due
        .filter(({ time }) => time <= end)
        .sort((a, b) => a.time - b.time || a.id - b.id)[0];
      if (next === undefined) break;
      cancel(next.id);
      now = Math.max(now, next.time);
      next.run();
      await settle();
    }
    now = end;
  };
  class Clock extends Date {
    constructor(...args: [] | [number | string]) {
      super(args.length === 0 ? now : args[0]);
    }
    static override now = () => now;
  }
  let drawn = seed * 1_000;
  const crypto = {
    getRandomValues: (out: Uint8Array) => {
      for (let i = 0; i < out.length; i += 1) {
        drawn = (Math.imul(drawn ^ (drawn >>> 15), 2_246_822_519) + 1_013_904_223) >>> 0;
        out[i] = drawn >>> 11;
      }
      return out;
    },
  };

  // The server.
  const rows = new Rows();
  const pages = new Set<Opened>();
  const store = { change: (_user: string, work: (rows: DraftRows) => unknown) => work(rows) };
  const account = accountDrafts(store as unknown as UserDraftsStore, (_user, drafts) => {
    for (const one of pages) {
      after(10, () => one.isUp && one.hear.forEach((fn) => fn({ type: "drafts_changed", drafts })));
    }
  });
  let isAway = false;
  let isSlow = false;
  const taken = new Set<string>();
  const serve = (what: string, body: Record<string, unknown>): unknown => {
    if (what === "SENT")
      return { keptMs: 1, ...(taken.has(String(body.key)) ? { taken: {} } : {}) };
    const isRead = what === "GET";
    const answer = isRead
      ? account.read("u", body as { browser: string })
      : account.patch("u", body);
    if (!isRead) say("  account", JSON.stringify(body.saves), "->", JSON.stringify(answer));
    return JSON.parse(JSON.stringify(answer));
  };

  interface Opened {
    name: string;
    browser: Browser;
    isUp: boolean;
    hear: ((event: object) => void)[];
    text: () => string;
    parked: () => { id: string; text: string }[];
    openId: () => string | undefined;
    /** The words of the message this window sent last. */
    sent: readonly string[];
    /** What this browser has of the conversations' drafts. */
    talks: () => string[];
    /** Whether it shows a conversation. */
    isTalk: () => boolean;
    /** Whether its message is still on its way, and stands in the box. */
    isSending: () => boolean;
    /** Whether its box can begin a conversation now. */
    isReady: () => boolean;
    act: Record<"t" | "o" | "d" | "x" | "key", (what: string) => void> &
      Record<"p" | "n" | "e" | "s" | "c" | "b", () => void>;
    tell: (type: string, event: object) => void;
    /** `isKilled`: nothing of it gets out any more. */
    close: (isKilled: boolean) => void;
  }

  const open = async (browser: Browser, name: string): Promise<Opened> => {
    const listeners = new Map<string, Set<(event: object) => void>>();
    const heard = (type: string) => listeners.get(type) ?? new Set();
    const target = {
      addEventListener: (type: string, fn: (event: object) => void) =>
        void listeners.set(type, new Set([...heard(type), fn])),
      removeEventListener: (type: string, fn: (event: object) => void) =>
        void heard(type).delete(fn),
      dispatchEvent: (event: { type: string }) => self.tell(event.type, event),
      setTimeout: (run: () => void, ms: number) => after(ms, () => self.isUp && run()),
      clearTimeout: (id: number) => cancel(id),
    };
    let isCut = false;
    const write = (key: string, newValue: string | null) => {
      const oldValue = browser.get(key) ?? null;
      if (oldValue === newValue) return;
      if (newValue === null) browser.delete(key);
      else browser.set(key, newValue);
      for (const other of pages) {
        if (other === self || other.browser !== browser) continue;
        after(5, () => other.isUp && other.tell("storage", { key, oldValue, newValue }));
      }
    };
    const net = (what: string, body: unknown) => {
      if (what === "EVENTS") return void self.hear.push(body as (event: object) => void);
      return new Promise((resolve, reject) => {
        after(what === "PATCH" && isSlow ? 3_500 : 20, () => {
          if (isAway || isCut) return after(5, () => self.isUp && reject(new Error("offline")));
          const answer = serve(what, body as Record<string, unknown>);
          return after(20, () => self.isUp && resolve(answer));
        });
      });
    };
    const self = {
      name,
      browser,
      isUp: true,
      sent: [],
      hear: [],
      tell: (type: string, event: object) => heard(type).forEach((fn) => fn(event)),
    } as unknown as Opened;
    pages.add(self);
    let visibilityState = "visible";
    const app = page(
      {
        getItem: (key: string) => browser.get(key) ?? null,
        setItem: (key: string, value: string) => write(key, String(value)),
        removeItem: (key: string) => write(key, null),
        key: (index: number) => [...browser.keys()][index] ?? null,
        get length() {
          return browser.size;
        },
      },
      {
        get visibilityState() {
          return visibilityState;
        },
        ...target,
      },
      target,
      (run: () => void, ms: number) => after(ms ?? 0, () => self.isUp && run()),
      cancel,
      Clock,
      crypto,
      class {
        constructor(readonly type: string) {}
      },
      net,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ) as any;
    let isStarted = false;
    app.startAccountSync("u").then(() => (isStarted = true));
    while (!isStarted) await pass(20);

    const slot: string = app.draftKey("u", PROJECT);
    const list: string = app.draftSessionsKey("u", PROJECT);
    const entry = (id: string): Draft | null =>
      app.getDraftSession("u", PROJECT, id)?.draft ?? null;

    interface View {
      draftId?: string;
      id: string;
      text: string;
      /** Where the next letter goes. */
      caret: number;
      /** Of a conversation's box, or its stand-in: the text was typed there. */
      put?: (text: string) => void;
      timer: number | null;
      mark: Mark | null;
      save: () => void;
      saved: () => string;
      flush: () => void;
      unmount: () => void;
    }
    let view: View;
    const mount = (draftId?: string) => {
      const cached: Draft = (draftId === undefined ? app.loadDraft(slot) : entry(draftId)) ?? {};
      const id = cached.id ?? app.randomHex(16);
      const model = seed % 2 === 0 ? { modelRef: { modelId: "m" } } : {};
      const write = (d: Draft) =>
        d.text || d.sending || d.modelRef ? app.saveDraft(slot, d) : app.clearDraft(slot);
      const box = new app.BoxDraft(
        draftId === undefined
          ? { read: () => app.storedDraft(slot), write }
          : {
              read: () => app.storedDraftSession("u", PROJECT, draftId),
              write: (d: Draft) => app.saveDraftSession("u", PROJECT, draftId, d),
            },
        cached,
      );
      const one: View = {
        ...(draftId === undefined ? {} : { draftId }),
        id,
        text: cached.text ?? "",
        caret: cached.text?.length ?? 0,
        timer: null,
        mark: cached.sending ?? null,
        save: () => {
          if (one.timer !== null) cancel(one.timer);
          one.timer = null;
          const mine = { id: one.id, text: one.text, workspace: "", ...model };
          const marked = { ...mine, ...(one.mark === null ? {} : { sending: one.mark }) };
          const both = box.save(marked, (_text: string, place: (at: number) => number) => {
            one.caret = place(one.caret);
            return true;
          });
          one.id = both?.id ?? app.randomHex(16);
          one.text = both?.text ?? "";
          one.caret = Math.min(one.caret, one.text.length);
        },
        saved: () => box.saved,
        flush: () => {
          if (one.timer !== null) one.save();
        },
        unmount: () => {
          one.flush();
          target.removeEventListener(app.DRAFT_FLUSH_EVENT, one.flush);
          stop();
        },
      };
      target.addEventListener(app.DRAFT_FLUSH_EVENT, one.flush);
      const stop = app.watchCached(draftId === undefined ? slot : list, one.save);
      view = one;
      one.save();
      ask(one);
    };
    /** Messages on their way out of this page, by their keys. */
    const underWay = new Set<string>();
    const isTaken = (mark?: Mark | null) => mark?.key !== undefined && taken.has(mark.key);
    /** A page that finds a mark asks the server for the message (`whereArrived`). */
    const ask = (one: View) => {
      const { mark } = one;
      if (mark === null || underWay.has(mark.key ?? mark.sentAt)) return;
      after(40, () => {
        if (!self.isUp || view !== one || one.mark !== mark) return;
        if (isAway) return void after(500, () => ask(one));
        one.mark = null;
        if (!isTaken(mark)) return one.save();
        letGo(one, mark);
      });
    };
    /** The message has left the box, and the draft it was written in. */
    const letGo = (one: View, sent: Mark) => {
      if (view === one) {
        const { length } = one.text;
        one.text = app.textAfterSend(one.text, sent);
        one.caret = Math.max(0, one.caret - length + one.text.length);
        one.id = app.randomHex(16);
      }
      app.takeSentFromDraft("u", PROJECT, one.draftId, sent);
      const isKept = seed % 2 === 1 && one.draftId === undefined;
      if (view === one && (one.text !== "" || isKept)) one.save();
      else if (view === one) go();
    };
    const go = (draftId?: string) => {
      view.unmount();
      mount(draftId);
    };
    /** The stand-ins no box has taken over yet, by conversation. */
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const waiting = new Map<string, any>();
    /** The page of a conversation, whose box is there after a while. */
    const talk = (sessionId: string) => {
      const none = {
        id: "",
        timer: null,
        mark: null,
        save: () => {},
        saved: () => "",
        flush: () => {},
      };
      const held = waiting.get(sessionId);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let hook: { now: any; unmount: () => void } | null = null;
      const page: View = { ...none, text: "", caret: 0, unmount: () => hook?.unmount() };
      const hold = (text: string) => held?.save(text);
      const read = () => {
        if (view !== page) return;
        hook = app.mountHook(() => app.useSessionDraft(sessionId));
        hook!.now.outside.attach((text: string, place: (at: number) => number) => {
          if (page.put === hold) return false;
          [page.text, page.caret] = [text, place(page.caret)];
          return true;
        });
        if (held === undefined) arrive();
        else after(pick([0, 40, 250, 1_200]), arrive);
      };
      const arrive = () => {
        if (view !== page || !self.isUp) return;
        page.put = (text) => hook!.now.onTextChange(text);
        if (held === undefined) {
          page.text = hook!.now.typed();
          page.caret = page.text.length;
          return;
        }
        waiting.delete(sessionId);
        hook!.now.takeOver(held);
        page.put(page.text);
      };
      if (held !== undefined) [page.text, page.caret] = [held.text, held.text.length];
      page.put = hold;
      view = page;
      if (held === undefined) read();
      else after(pick([5, 40, 150, 600]), () => self.isUp && read());
    };
    /** As `settleDraft` in body/draft-view.tsx: what was typed after the message goes along. */
    const follow = (one: View, sent: Mark) => {
      if (one.timer !== null) cancel(one.timer);
      one.timer = null;
      const { text: held, saved } = one;
      const sessionId = `s${(talksBegun += 1)}`;
      const draft = new app.HeldDraft(app.sessionDraftKey("u", sessionId));
      const rest = app.textAfterSend(held, sent);
      if (rest !== "") draft.save(rest);
      waiting.set(sessionId, draft);
      one.text = "";
      app.takeSentFromDraft("u", PROJECT, one.draftId, sent, { saved: saved() });
      one.unmount();
      talk(sessionId);
    };
    mount();
    // The sidebar looks for those it lists (use-arrived-drafts.ts).
    for (const { id, draft } of JSON.parse(browser.get(list) ?? "[]") as {
      id: string;
      draft: Draft;
    }[])
      if (isTaken(draft.sending)) app.takeSentFromDraft("u", PROJECT, id, draft.sending);

    /** As body/draft-view.tsx sends: the draft is saved, the message posted, then it is let go of. */
    const send = async (from: View, words: readonly string[], follows = false) => {
      const { draftId, text } = from;
      const typed = new Map(words.map((word) => [word, live.get(word)]));
      self.sent = words;
      const sentAt = new Clock().toISOString() + drawn;
      const sent = { sentAt, text, skills: [], attachments: [] };
      from.mark = app.sendingMark(sent);
      from.save();
      underWay.add(sentAt);
      const leaving = app.leaveDraft(draftId === undefined ? slot : list, text, draftId);
      const messageKey = `m${sentAt}`;
      const fate = pick(["taken", "taken", "taken", "refused", "lost"] as const);
      const wait = pick([20, 20, 300, 1_500, 3_000]);
      const query = new URLSearchParams(await leaving.saved);
      const mark = app.sendingMark(sent, { to: "s", key: messageKey });
      underWay.add(messageKey);
      if (view === from) from.mark = mark;
      app.notePosted("u", PROJECT, draftId, mark);
      leaving.postedTo({ sessionId: "s", messageKey });
      const answer = await new Promise<"taken" | "refused" | "lost">((resolve) => {
        after(20, () => {
          const isAnswered = isAway || isCut;
          if (isAnswered) return after(5, () => self.isUp && resolve("refused"));
          return after(wait, accept);
        });
        // It has got there: from here on the page can go.
        const accept = () => {
          say(" ", name, "message", fate, text, query.toString());
          if (fate === "refused") return after(20, () => self.isUp && resolve(fate));
          const [key, browser, name_] = [
            query.get("draft"),
            query.get("browser"),
            query.get("try"),
          ];
          account.sent("u", { key: key!, browser: browser!, try: name_! });
          taken.add(messageKey);
          // Typed again since, a word is another one.
          drop(words.filter((word) => live.get(word) === typed.get(word)));
          return after(20, () => self.isUp && resolve(fate));
        };
      });
      from.mark = null;
      underWay.delete(sentAt);
      underWay.delete(messageKey);
      if (answer === "refused") {
        if (view === from) from.save();
      } else {
        // A lost answer is asked for, by the message's key.
        if (follows && answer === "taken" && view === from) follow(from, { sentAt, text });
        else letGo(from, { sentAt, text });
      }
      leaving.end();
    };

    const type = () => {
      if (view.put !== undefined) return view.put(view.text);
      if (view.timer !== null) cancel(view.timer);
      const one = view;
      one.timer = after(300, () => self.isUp && one.save());
    };
    Object.assign(self, {
      text: () => view.text,
      openId: () => view.draftId,
      isTalk: () => view.put !== undefined,
      isSending: () => view.mark !== null,
      isReady: () => view.put === undefined && view.mark === null && view.text.trim() !== "",
      talks: () =>
        Array.from({ length: talksBegun }, (_, i) => app.sessionDraftKey("u", `s${i + 1}`)).map(
          (key) => app.loadDraft(key).text ?? "",
        ),
      parked: () =>
        (JSON.parse(browser.get(list) ?? "[]") as { id: string; draft: Draft }[]).map((e) => ({
          id: e.id,
          text: e.draft.text ?? "",
        })),
      act: {
        t: (word: string) => {
          view.text += (view.text === "" ? "" : " ") + word;
          view.caret = view.text.length;
          type();
        },
        key: (letter: string) => {
          const { text, caret } = view;
          view.text = text.slice(0, caret) + letter + text.slice(caret);
          view.caret += 1;
          type();
        },
        x: (text: string) => {
          view.text = text;
          view.caret = text.length;
          const { draftId, id, mark } = view;
          const out = app.messageOut(draftId === undefined ? slot : list, id, draftId);
          const next = app.afterEdit({ id, mark, out }, text, 0);
          [view.id, view.mark] = [next.id, next.mark];
          type();
        },
        p: () => {
          app.prepareNewChatDraft("u", PROJECT);
          go();
        },
        n: () => go(),
        o: (id: string) => go(id),
        e: () => {
          view.text = "";
          view.caret = 0;
          if (view.put !== undefined) return view.put("");
          view.id = app.randomHex(16);
          view.save();
        },
        // One at a time from a page.
        s: () => {
          if (view.mark === null) void send(view, words(view.text));
        },
        c: () => {
          // Pressed into, wherever words from elsewhere have left it.
          view.caret = view.text.length;
          void send(view, words(view.text), true);
        },
        b: () => {
          view.unmount();
          talk(`s${talksBegun}`);
        },
        d: (id: string) => {
          app.removeDraftSession("u", PROJECT, id);
          if (view.draftId === id) {
            view.text = "";
            go();
          }
        },
      },
      close: (isKilled: boolean) => {
        if (isKilled) isCut = true;
        else view.unmount();
        visibilityState = "hidden";
        self.tell("visibilitychange", {});
        self.isUp = false;
        pages.delete(self);
      },
    });
    return self;
  };

  // The person, and what they know of their words.
  /** With the number of the act that typed it. */
  const live = new Map<string, number>();
  let talksBegun = 0;
  const gone = new Set<string>();
  const drop = (list: readonly string[]) =>
    list.forEach((word) => {
      live.delete(word);
      gone.add(word);
    });
  const onAccount = () => {
    const { drafts } = account.read("u", { browser: "x" }) as { drafts: Record<string, unknown> };
    return Object.values(drafts).flatMap((value) => {
      const { text, draft } = value as Draft & { draft?: Draft };
      return words(text ?? draft?.text);
    });
  };
  const faults = (there: readonly string[]): Omit<Faults, "acts"> | null => {
    const lost = [...live.keys()].filter((word) => !there.includes(word));
    const back = [...gone].filter((word) => there.includes(word));
    const twice = there.filter((word, i) => there.indexOf(word) !== i);
    const pieces = there.filter((word) => !live.has(word) && !gone.has(word));
    const all = { lost, back, twice, pieces };
    return Object.values(all).some((some) => some.length > 0) ? all : null;
  };

  const computer: Browser = new Map();
  const phone: Browser = new Map();
  if (isUsed) for (const word of leaveUsed(rows, computer, phone)) live.set(word, -1);
  const devices = [
    await open(computer, "one"),
    seed % 4 === 1 ? await open(new Map(), "tablet") : await open(computer, "two"),
    await open(phone, "phone"),
  ];
  let here = 0;
  const done: string[] = [];
  await pass(3_000);
  for (let i = 0; i < acts; i += 1) {
    const one = devices[here]!;
    let act = pick(kinds);
    let what = "";
    if (act === "t") {
      what = `w${i}`;
      live.set(what, i);
      one.act.t(what);
    } else if (act === "c") {
      if (!one.isReady()) continue;
      one.act.c();
      await pass(pick([5, 60, 400, 1_600, 3_050]));
      const pause = pick([15, 30, 120, 290]);
      for (let word = 0; word < 3; word += 1) {
        what = `w${i}q${word}long`;
        live.set(what, i);
        // As one types on after Enter: often right behind the last word of the message.
        if (one.text() !== "" && !(word === 0 && one.isSending() && chance() < 0.5)) {
          one.act.key(" ");
        }
        for (const letter of what) {
          one.act.key(letter);
          await pass(pause);
        }
      }
    } else if (act === "b") {
      if (talksBegun === 0) continue;
      one.act.b();
    } else if (act === "x") {
      if (one.isTalk()) continue;
      // Over the message that waits, or in the box that it has left.
      const { sent } = one;
      const text = one.text().trim();
      if (sent.length === 0 || ![sent.join(" "), ""].includes(text)) continue;
      if (text === "" && sent.some((word) => live.has(word))) continue;
      what = [...sent.slice(0, -1), `w${i}`].join(" ");
      if (text !== "") drop(sent);
      for (const word of words(what)) live.set(word, i);
      for (const word of words(what)) gone.delete(word);
      one.act.x(what);
    } else if (act === "p" || act === "n") {
      if (one.text().trim() === "" || one.openId() !== undefined) act = "n";
      one.act[act]();
    } else if (act === "o" || act === "d") {
      const parked = one.parked();
      if (parked.length === 0) continue;
      const { id, text } = pick(parked);
      what = id;
      if (act === "d") drop(words(one.openId() === id ? one.text() : text));
      one.act[act](id);
    } else if (act === "e" || act === "s") {
      if (one.text().trim() === "" || (act === "s" && one.isTalk())) continue;
      if (act === "e") drop(words(one.text()));
      one.act[act]();
    } else if (act === "r" || act === "k") {
      if (act === "k" || chance() < 0.5) await pass(1_000);
      one.close(act === "k");
      devices[here] = await open(one.browser, one.name);
      devices[here]!.sent = one.sent;
    } else if (act === "w" || act === "W") {
      if (act === "w") await pass(4_000);
      here = (here + 1 + Math.floor(chance() * 2)) % 3;
    } else if (act === "L") {
      isSlow = true;
      after(8_000, () => (isSlow = false));
    } else {
      isAway = true;
      after(8_000, () => {
        isAway = false;
        for (const p of pages) p.hear.forEach((fn) => fn({ type: "resync_required" }));
      });
    }
    done.push(act + what);
    say(devices[here]!.name, act, what, "box", devices[here]!.text(), devices[here]!.parked());
    await pass(pick([30, 340, 1_150, 4_000]));
    if (i % 5 !== 4 && i !== acts - 1) continue;
    if (isAway) await pass(9_000);
    await pass(130_000);
    const found = faults(onAccount());
    if (found !== null) return { ...found, acts: done.slice(-12).join(" ") };
  }
  if (isAway) await pass(9_000);
  await pass(130_000);
  const fresh = await open(new Map(), "a new browser");
  await pass(3_000);
  const parked = fresh.parked().map(({ text }) => text);
  const shown = [fresh.text(), ...parked, ...fresh.talks()].flatMap(words);
  const found = faults(shown);
  return found === null ? null : { ...found, acts: "a new browser" };
}

/**
 * What weeks with the version before this one left: a slot with words, parked drafts in one row, an
 * edit the computer had not saved, and a phone that has not been opened since. Returns the words.
 */
function leaveUsed(rows: Rows, computer: Browser, phone: Browser): string[] {
  const slot = { id: "0a", text: "u1", workspace: "", modelRef: { modelId: "m" } };
  const parked = [3, 2, 1].map((n) => ({
    id: `draft-0000000${n}`,
    savedAt: `2026-12-0${n}T09:00:00.000Z`,
    draft: { id: `0${n}`, text: `u1${n} u2${n}`, workspace: "" },
  }));
  rows.tables.drafts.set(`chat:${PROJECT}`, JSON.stringify(slot));
  rows.tables.drafts.set(`parked:${PROJECT}`, JSON.stringify(parked));
  for (const browser of [computer, phone]) {
    browser.set("penguin.draftsImported.u", "1");
    browser.set("penguin.prefsImported", "1");
  }
  computer.set(`penguin.chatDraft.u.${PROJECT}`, JSON.stringify({ ...slot, text: "u1 u2" }));
  computer.set(`penguin.chatDrafts.u.${PROJECT}`, JSON.stringify(parked));
  computer.set("penguin.syncPending.u", JSON.stringify({ prefs: [], drafts: [`chat:${PROJECT}`] }));
  phone.set(`penguin.chatDraft.u.${PROJECT}`, JSON.stringify({ id: "09", text: "o1 o2" }));
  const old = [{ id: "draft-0000000f", savedAt: "2026-11-01", draft: { id: "0f", text: "o3" } }];
  phone.set(`penguin.chatDrafts.u.${PROJECT}`, JSON.stringify([...old, parked[2]]));
  return ["u1", "u2", "u11", "u21", "u12", "u22", "u13", "u23"];
}
