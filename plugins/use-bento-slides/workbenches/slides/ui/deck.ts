// The decks and the open one. One deck is one file the handler serves. The page keeps the editor and
// the file in step:
//   - the person edits   -> the frame reports the document -> saved to the file;
//   - the Agent edits    -> the handler's stream says the file changed -> loaded into the editor,
//     with whatever the person did meanwhile replayed on top (./sync.ts).
// The editor never talks to anything but this page: its frame has no origin of its own and a
// policy that allows no connection, so the Bento runtime cannot reach the network or the app.
import { toast } from "@prismshadow/penguin-kit";
import { api, getJson, send } from "./api.js";
import {
  bridge,
  captureSave,
  connectSave,
  editorDocument,
  editorToken,
  keepSettings,
  withoutFolders,
} from "./bridge.js";
import { ENTRIES, editorLook, onLookChange } from "./editor-look.js";
import { createStore } from "./store.js";
import { S, locale } from "./strings.js";
import {
  type Clash,
  type Edits,
  diff,
  formatDeck,
  htmlWithDeck,
  isEmpty,
  parseDeck,
  replay,
} from "./sync.js";
import type { DeckDoc, DeckRow } from "./types.js";

const RUNTIME = "vendor/bento-slides-1.2.13.runtime.txt";
const SAVE_AFTER_MS = 700;
const RETRY_AFTER_MS = 5_000;
const LOAD_TIMEOUT_MS = 30_000;
const TAG = "__slides";
/** What the editor's frame may load: itself, inline, and nothing over the network. */
const FRAME_POLICY = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' blob:",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "font-src data:",
  "media-src data: blob:",
  "connect-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

/** What the line beside the title says about the file. */
export type Sync =
  "" | "opening" | "synced" | "saving" | "theirs" | "merged" | "offline" | "notSaved";

export interface OpenDeck {
  id: string;
  token: string;
  /** What the editor's frame loads. */
  html: string;
  /** The file's revision the editor is in step with, and its document. */
  rev: string;
  base: DeckDoc;
  /** The editor's document when it was last in step with the file; and now. */
  shown: DeckDoc;
  mine: DeckDoc;
  /** Edits already in the editor that no save has put in the file. */
  carry: Edits[];
  /** Some of them went over what somebody else had saved: the file keeps that version. */
  clashed: boolean;
  ready: boolean;
  /** The file was removed under the editor: nothing is saved until it is back. */
  gone: boolean;
  timer: ReturnType<typeof setTimeout> | undefined;
  turn: Promise<unknown>;
}

/** Room for the conversation beside the slides: as wide as the page's `lg:` classes begin. */
const roomy = matchMedia("(min-width: 64rem)");

export const page = createStore<{
  view: "loading" | "start" | "deck" | "unsupported";
  decks: DeckRow[];
  list: "loading" | "ready" | "error";
  open: OpenDeck | null;
  title: string;
  sync: Sync;
  ready: boolean;
  gone: boolean;
  slide: { index: number; id: string | null; total: number };
  selection: string[];
  /** What stands beside the slide: the conversation, the editor's own settings, or nothing. */
  side: "chat" | "format" | null;
  /** Asked before the edits to a removed deck are given up; null: stay. */
  leaving: ((answer: "keep" | "drop" | null) => void) | null;
}>({
  view: "loading",
  decks: [],
  list: "loading",
  open: null,
  title: "",
  sync: "",
  ready: false,
  gone: false,
  slide: { index: 0, id: null, total: 0 },
  selection: [],
  side: roomy.matches ? "chat" : null,
  leaving: null,
});

const current = () => page.get().open;
const setSync = (sync: Sync) => page.set({ sync });
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

let runtime: string | null = null;
/** Who answers a comment: the person signed in to the app. */
let author: string = S.you;
void fetch("/api/me")
  .then((answer) => answer.json() as Promise<{ user?: { userId?: string; displayName?: string } }>)
  .then(({ user }) => (author = user?.displayName || user?.userId || author))
  .catch(() => {});
let connected = false;
let frame: HTMLIFrameElement | null = null;
/** The editor's frame, from the part that draws it. */
export const setEditorFrame = (element: HTMLIFrameElement | null) => {
  frame = element;
};
export const focusEditor = () => frame?.focus();

// ---- the list -----------------------------------------------------------------------------

let listRequest = 0;
export async function refreshDecks(): Promise<void> {
  if (!connected) return start();
  const request = ++listRequest;
  try {
    const { decks } = await getJson<{ decks: DeckRow[] }>("/decks");
    if (request !== listRequest) return;
    const open = current();
    const row = decks.find((deck) => deck.id === open?.id);
    page.set({
      decks,
      list: "ready",
      ...(open && { title: row?.title || open.shown.title || S.untitled }),
    });
  } catch {
    if (request === listRequest) page.set({ list: "error" });
  }
}

/** Keeps concurrent edits and the file's identity, its history and its linked conversation. */
export async function renameDeck(deck: DeckRow, title: string): Promise<void> {
  const now = await getJson<{ text: string; rev: string }>(`/decks/${deck.id}`);
  const doc = parseDeck(now.text);
  if ((doc.title?.trim() || deck.id) !== deck.title.trim())
    throw Object.assign(new Error(), { status: 409 });
  doc.title = title;
  const response = await send(`/decks/${deck.id}`, "PUT", { text: formatDeck(doc), base: now.rev });
  if (!response.ok) throw Object.assign(new Error(), { status: response.status });
  await refreshDecks();
}

export async function removeDeck(id: string): Promise<void> {
  const res = await api(`/decks/${id}`, { method: "DELETE" });
  if (!res.ok) throw new Error(String(res.status));
  await refreshDecks();
}

// ---- the editor frame ---------------------------------------------------------------------

const script = (code: string) => `<script>${code}</` + "script>";

/** A function of this page's, called inside the frame: its text and its arguments as JSON. */
const run = (work: (...args: never[]) => void, ...args: unknown[]) =>
  script(`(${work.toString()})(${args.map((arg) => JSON.stringify(arg)).join(",")})`);

/** The frame's policy, its look and language inside this page, and the save key it hands on. */
function frameHead(token: string): string {
  const { css, theme } = editorLook();
  return [
    `<meta http-equiv="Content-Security-Policy" content="${FRAME_POLICY}">`,
    `<style id="penguin-look">${css}</style>`,
    run(keepSettings, {
      "bento-lang": locale === "zh" ? "zh-Hans" : "en",
      "bento-theme": theme,
      "bento-ed-panels": JSON.stringify({ left: 156, right: 260 }),
      "bento-auto-check": "off",
      "bento-slideshow-started": "1",
      // Bento asks for it at the first answer to a comment, in a window its frame may not open: without
      // a name it takes none.
      "bento-author": author,
    }),
    run(withoutFolders),
    script(
      `(${connectSave.toString()})(${JSON.stringify(token)},(${captureSave.toString()}),${JSON.stringify(S.saveDeck)})`,
    ),
  ].join("");
}

function frameHtml(doc: DeckDoc, token: string, end: string): string {
  return htmlWithDeck(runtime!, doc)
    .replace(/<head>/i, () => `<head>${frameHead(token)}`)
    .replace(/<\/body>/i, () => `${end}</body>`);
}

/** The deck to look at, not to edit: it starts at once, and says so when Escape ends it. */
export function playerHtml(doc: DeckDoc, token: string): string {
  return frameHtml({ ...doc, readonly: true }, token, run(play, token));
}

/** Runs inside the player's frame. Nothing outside it sees a key pressed there. */
function play(token: string) {
  const begin = () => {
    if (!document.querySelector(".ed-player")) return;
    loaded.disconnect();
    window.focus();
    parent.postMessage({ __slides: 1, token, type: "playing" }, "*");
  };
  const loaded = new MutationObserver(begin);
  loaded.observe(document.body, { childList: true, subtree: true });
  begin();
  // The bar with the way back is outside this frame: it shows while the pointer is up here.
  let top = false;
  const watch = ({ clientY }: PointerEvent) => {
    if (clientY < 40 === top) return;
    top = !top;
    parent.postMessage({ __slides: 1, token, type: "top", top }, "*");
  };
  window.addEventListener("pointermove", watch);
  window.addEventListener("pointerdown", watch);
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      parent.postMessage({ __slides: 1, token, type: "close" }, "*");
    },
    true,
  );
}

function tellEditor(message: Record<string, unknown>) {
  const token = current()?.token;
  if (token) frame?.contentWindow?.postMessage({ [TAG]: 1, token, ...message }, "*");
}
export function setSide(side: "chat" | "format" | null) {
  page.set({ side });
  tellEditor({ type: "format", open: side === "format" });
}
/** Opens a window of the editor's own over the slides. */
export function pressInEditor(what: keyof typeof ENTRIES | "properties" | "pictures" | "keys") {
  if (!roomy.matches && page.get().side === "chat") setSide(null);
  const words = what in ENTRIES ? ENTRIES[what as keyof typeof ENTRIES][locale] : null;
  tellEditor({ type: "press", what, words, done: S.done });
  frame?.focus();
}
// Without that room the conversation takes the slides' place, and only when it is asked for.
roomy.addEventListener("change", () => {
  if (!roomy.matches && page.get().side === "chat") setSide(null);
});

interface Loaded {
  before: DeckDoc;
  doc: DeckDoc;
}
let loads = 0;
const waiting = new Map<number, { done: (message: Loaded) => void; wait: () => void }>();

function frameRequest(o: OpenDeck, request: { type: string; json?: string }): Promise<Loaded> {
  const id = ++loads;
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // From the last sign of life: the editor takes no document while somebody writes in a box.
    const wait = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        waiting.delete(id);
        reject(new Error(S.transferFailed));
      }, LOAD_TIMEOUT_MS);
    };
    wait();
    waiting.set(id, {
      wait,
      done: (message) => {
        clearTimeout(timer);
        waiting.delete(id);
        resolve(message);
      },
    });
    frame?.contentWindow?.postMessage({ [TAG]: 1, token: o.token, id, ...request }, "*");
  });
}
/** Hands the editor a document; resolves with what it held just before and what it shows now. */
const loadIntoEditor = (o: OpenDeck, doc: DeckDoc) =>
  frameRequest(o, { type: "load", json: JSON.stringify(doc) });

const currentDocument = async (o: OpenDeck) =>
  o.ready ? (await frameRequest(o, { type: "read" })).doc : o.mine;

/** The open deck as its file has it once every edit is saved; throws where it can't be. */
export async function savedSnapshot(o: OpenDeck): Promise<DeckDoc> {
  return inTurn(o, async () => {
    if (current() !== o || !o.ready || o.gone) throw new Error(o.gone ? S.gone : S.transferFailed);
    const doc = await currentDocument(o);
    if (current() !== o) throw new Error(S.transferFailed);
    o.mine = doc;
    clearTimeout(o.timer);
    await save(o, true);
    if (current() !== o || o.gone || unsaved(o).length) throw new Error(S.notSaved);
    return o.mine;
  });
}

export async function saveCurrent(): Promise<void> {
  const o = current();
  if (!o) return;
  try {
    await savedSnapshot(o);
  } catch (error) {
    setSync("notSaved");
    toast.error(S.saveFailed(reason(error)));
  }
}

function hearEditor(event: MessageEvent) {
  const message = event.data;
  const o = current();
  if (!message || message[TAG] !== 1 || o === null || message.token !== o.token) return;
  // The editor and the player share the token, and either may ask for a save.
  if (message.type === "save") void saveCurrent();
  if (event.source !== frame?.contentWindow) return;
  if (message.type === "ready") {
    o.shown = message.doc;
    o.mine = message.doc;
    o.ready = true;
    page.set({ ready: true, sync: "synced" });
    countSlides(o);
    setSide(page.get().side);
    void refreshDecks();
  } else if (message.type === "format") {
    setSide(message.open ? "format" : null);
  } else if (message.type === "changed") {
    o.mine = message.doc;
    countSlides(o);
    scheduleSave(o);
  } else if (message.type === "loaded" || message.type === "read") {
    waiting.get(message.id)?.done(message);
  } else if (message.type === "waits") {
    waiting.get(message.id)?.wait();
  } else if (message.type === "cursor") {
    page.set({
      slide: { ...page.get().slide, index: message.index, id: message.slideId },
      selection: message.selection,
    });
  }
}

function countSlides(o: OpenDeck) {
  const total = o.mine.slides.length;
  if (total !== page.get().slide.total) page.set({ slide: { ...page.get().slide, total } });
}

// ---- keeping the editor and the file in step ----------------------------------------------

/** Runs `work` after whatever this deck is already doing: saves and loads never interleave. */
function inTurn<T>(o: OpenDeck, work: () => Promise<T>): Promise<T> {
  const run = o.turn.then(work, work);
  o.turn = run.catch(() => undefined);
  return run;
}

/** Edits the person made that the file does not hold yet. */
const unsaved = (o: OpenDeck) =>
  [...o.carry, diff(o.shown, o.mine)].filter((edits) => !isEmpty(edits));

function scheduleSave(o: OpenDeck) {
  clearTimeout(o.timer);
  setSync("saving");
  o.timer = setTimeout(() => void inTurn(o, () => save(o)), SAVE_AFTER_MS);
}

/** Puts what the person did in the file now, for whoever reads it next. */
export async function saveNow(o: OpenDeck): Promise<void> {
  clearTimeout(o.timer);
  await inTurn(o, () => save(o));
}

async function save(o: OpenDeck, explicit = false): Promise<void> {
  if (current() !== o || !o.ready || o.gone) return;
  if (unsaved(o).length === 0) return setSync("synced");
  const mine = o.mine;
  let res: Response;
  try {
    res = await send(`/decks/${o.id}`, "PUT", {
      text: formatDeck(mine),
      base: o.rev,
      clashed: o.clashed,
    });
  } catch (error) {
    setSync("offline");
    clearTimeout(o.timer);
    o.timer = setTimeout(() => void saveNow(o), RETRY_AFTER_MS);
    if (explicit) throw error;
    return;
  }
  if (res.status === 409) {
    const now = await res.json();
    await takeTheirs(o, now.rev, now.text, explicit);
    return;
  }
  if (res.status === 404) {
    deckGone(o);
    if (explicit) throw new Error(S.gone);
    return;
  }
  if (!res.ok) {
    const detail = await res.json().catch(() => null);
    const why = String(detail?.error?.message || detail?.error || `HTTP ${res.status}`);
    setSync("notSaved");
    if (explicit) throw new Error(why);
    toast.error(S.saveFailed(why));
    return;
  }
  o.rev = (await res.json()).rev;
  o.base = parseDeck(formatDeck(mine));
  o.shown = mine;
  o.carry = [];
  o.clashed = false;
  if (o.mine !== mine) scheduleSave(o);
  else setSync("synced");
  void refreshDecks();
}

/**
 * The file moved on under the editor (the Agent wrote it, or another window): put its document in the editor with
 * the person's unsaved edits replayed on it, then save the result when there were any.
 */
async function takeTheirs(o: OpenDeck, rev: string, text: string, explicit = false): Promise<void> {
  if (current() !== o || rev === o.rev) return;
  let theirs: DeckDoc;
  try {
    theirs = parseDeck(text);
  } catch (error) {
    // Half-written by the Agent, or broken: the editor keeps what it has until the next write.
    toast.warning(S.badFile(reason(error)));
    return;
  }
  let clashes: Clash[] = [];
  /** The document each set of edits was made on, which says what they went over. */
  const madeOn = new Map<Edits, DeckDoc>();
  for (let round = 0; round < 4; round++) {
    const { base, mine: used } = o;
    const pending = unsaved(o);
    for (const edits of pending) if (!madeOn.has(edits)) madeOn.set(edits, base);
    const merged = replay(
      theirs,
      pending.map((edits) => ({ edits, base: madeOn.get(edits) })),
    );
    clashes = merged.clashes;
    const loaded = await loadIntoEditor(o, merged.doc);
    if (current() !== o) return;
    // What the person did between our reading of the editor and the editor taking the document.
    const late = diff(used, loaded.before);
    o.carry = pending;
    o.shown = loaded.doc;
    o.mine = loaded.doc;
    o.base = theirs;
    o.rev = rev;
    if (isEmpty(late)) break;
    madeOn.set(late, base);
    o.carry = [...pending, late];
  }
  if (clashes.length > 0) {
    o.clashed = true;
    toast.info(S.clashes(clashes.length));
  }
  if (o.carry.length > 0) {
    setSync("merged");
    await save(o, explicit);
  } else {
    setSync("theirs");
    setTimeout(() => current() === o && unsaved(o).length === 0 && setSync("synced"), 2500);
  }
  countSlides(o);
  void refreshDecks();
}

/** Read in turn: an answer from before this page's own newer save would put old words back. */
const fileChanged = (o: OpenDeck, rev?: string): Promise<void> =>
  inTurn(o, async () => {
    if (rev !== undefined && rev === o.rev) return;
    const res = await api(`/decks/${o.id}`).catch(() => null);
    if (res === null || current() !== o) return;
    if (res.status === 404) return deckGone(o);
    if (!res.ok) return;
    const now = await res.json();
    if (o.gone) {
      // The file is back: the deck is in step with it again from here.
      o.gone = false;
      page.set({ gone: false });
    }
    await takeTheirs(o, now.rev, now.text);
  });

/**
 * The open deck's file was removed (the Agent deleted it, or another page did). The editor keeps
 * what the person sees and saves nothing more; they can keep it as a new deck.
 */
function deckGone(o: OpenDeck) {
  if (current() !== o || o.gone) return;
  o.gone = true;
  clearTimeout(o.timer);
  page.set({ gone: true, sync: "" });
}
export async function keepCopy(): Promise<void> {
  const o = current();
  if (o) await openDeck(await addCopy(o));
}
async function addCopy(o: OpenDeck): Promise<string> {
  const doc = await currentDocument(o);
  const id = await addDeck(doc.title || S.untitled, doc);
  forgetEdits(o);
  return id;
}
/** What the person did to it is kept elsewhere, or given up. */
function forgetEdits(o: OpenDeck) {
  o.shown = o.mine;
  o.carry = [];
}

/** Whether a removed deck may be left: edits that are only in the editor are asked about first. */
async function mayLeave(o: OpenDeck): Promise<boolean> {
  o.mine = await currentDocument(o);
  if (unsaved(o).length === 0) return true;
  const answer = await new Promise<"keep" | "drop" | null>((leaving) => page.set({ leaving }));
  page.set({ leaving: null });
  if (answer === null) return false;
  if (answer === "keep") await addCopy(o);
  else forgetEdits(o);
  return true;
}

// ---- opening and closing ------------------------------------------------------------------

let opening = 0;
/** Leaves the open deck with its edits saved; false when they could not be, or a later call won. */
async function settle(next: number): Promise<boolean> {
  const previous = current();
  if (previous?.gone) return (await mayLeave(previous)) && next === opening;
  if (previous?.ready) {
    const latest = await currentDocument(previous);
    if (next !== opening) return false;
    previous.mine = latest;
    await saveNow(previous);
    if (next !== opening || unsaved(previous).length > 0) return false;
  }
  return true;
}

export async function openDeck(id: string): Promise<void> {
  const next = ++opening;
  if (!(await settle(next))) return;
  const now = await getJson<{ text: string; rev: string }>(`/decks/${id}`);
  if (runtime === null) {
    const response = await fetch(RUNTIME);
    if (!response.ok) throw new Error(String(response.status));
    runtime = await response.text();
  }
  if (next !== opening) return;
  let doc: DeckDoc;
  try {
    doc = parseDeck(now.text);
  } catch (error) {
    toast.error(S.badFile(reason(error)));
    return;
  }
  const token = editorToken();
  page.set({
    open: {
      id,
      token,
      html: frameHtml(editorDocument(doc), token, run(bridge, token)),
      rev: now.rev,
      base: doc,
      shown: doc,
      mine: doc,
      carry: [],
      clashed: false,
      ready: false,
      gone: false,
      timer: undefined,
      turn: Promise.resolve(),
    },
    view: "deck",
    title: doc.title || S.untitled,
    sync: "opening",
    ready: false,
    gone: false,
    slide: { index: 0, id: null, total: doc.slides.length },
    selection: [],
  });
  await refreshDecks();
}

async function addDeck(title: string, doc: DeckDoc): Promise<string> {
  const res = await send("/decks", "POST", { id: title, text: formatDeck(doc) });
  if (!res.ok) throw new Error(`${res.status}`);
  return (await res.json()).id;
}
export async function createDeck(title: string, doc: DeckDoc): Promise<void> {
  const previous = current();
  if (previous?.gone && !(await mayLeave(previous))) return;
  await openDeck(await addDeck(title, doc));
}

export async function showFiles(): Promise<void> {
  const next = ++opening;
  const previous = current();
  try {
    if (previous?.gone) {
      if (!(await mayLeave(previous))) return;
    } else if (previous?.ready) await savedSnapshot(previous);
  } catch (error) {
    toast.error(S.saveFailed(reason(error)));
    return;
  }
  if (next !== opening) return;
  // Nothing of it is saved any more.
  if (previous) {
    clearTimeout(previous.timer);
    previous.gone = true;
  }
  page.set({ open: null, view: "start", sync: "", ready: false, gone: false });
  await refreshDecks();
}

// ---- files in and out ---------------------------------------------------------------------

export async function download(title: string | undefined, suffix: string, bytes: Blob | string) {
  const name = `${(title || "deck").replace(/[\\/:*?"<>|]+/g, " ").trim() || "deck"}.${suffix}`;
  const res = await api(`/export?name=${encodeURIComponent(name)}`, {
    method: "POST",
    headers: { "content-type": "application/octet-stream" },
    body: bytes,
  });
  if (!res.ok) throw new Error(S.transferFailed);
  const link = document.createElement("a");
  link.href = `../api/${(await res.json()).href}`;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
}

/** The deck as a page of its own, with the editor in it. */
export const deckPage = (doc: DeckDoc) => htmlWithDeck(runtime!, doc);

/**
 * Puts an earlier version in the editor as the person's own edit: it is saved like one (the
 * Agent's later changes are replayed on it the usual way), and Bento's undo takes it back.
 */
export async function restore(o: OpenDeck, name: string): Promise<void> {
  let doc: DeckDoc;
  try {
    const { text } = await getJson<{ text: string }>(
      `/decks/${o.id}/history/${encodeURIComponent(name)}`,
    );
    doc = parseDeck(text);
  } catch (error) {
    toast.error(S.restoreFailed(reason(error)));
    return;
  }
  const taken = await inTurn(o, async () => {
    if (current() !== o) return false;
    const loaded = await loadIntoEditor(o, doc);
    if (current() !== o) return false;
    o.mine = loaded.doc;
    return true;
  }).catch(() => false);
  if (taken) scheduleSave(o);
}

// ---- the server's side --------------------------------------------------------------------

function listen() {
  window.addEventListener("message", hearEditor);
  onLookChange(() => tellEditor({ type: "look", look: editorLook() }));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && page.get().view === "start") void refreshDecks();
  });
  const events = new EventSource("../api/events");
  let lost = false;
  events.onerror = () => {
    lost = true;
  };
  events.onopen = () => {
    if (!lost) return;
    lost = false;
    // What changed while the stream was down was never announced: look again.
    void refreshDecks();
    const o = current();
    if (o) void fileChanged(o).then(() => (unsaved(o).length > 0 ? saveNow(o) : undefined));
  };
  events.addEventListener("decks", (event) => {
    const { changed, removed, rev } = JSON.parse(event.data) as {
      changed: string[];
      removed: string[];
      rev?: string;
    };
    void refreshDecks();
    const o = current();
    if (o === null) return;
    if (removed.includes(o.id)) deckGone(o);
    else if (changed.includes(o.id)) void fileChanged(o, rev);
  });
}

export async function start(): Promise<void> {
  page.set({ view: "start", list: "loading" });
  try {
    const info = await getJson<{ supported: boolean }>("/info");
    if (!info.supported) return page.set({ view: "unsupported" });
    if (!connected) listen();
    connected = true;
    await refreshDecks();
  } catch {
    page.set({ list: "error" });
  }
}
