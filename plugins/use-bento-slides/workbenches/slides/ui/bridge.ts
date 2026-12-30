import type { DeckDoc } from "./types.js";

// A workbench can be opened from a LAN host over HTTP, where randomUUID is unavailable.
export function editorToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The embedded editor starts a sharing room unless the document explicitly turns it off. */
export function editorDocument(doc: DeckDoc): DeckDoc {
  if (typeof globalThis.crypto?.subtle?.generateKey === "function") return doc;
  const local: DeckDoc = { ...doc, collab: { on: false } };
  if (local["template"]) {
    // Bento opens templates as fresh documents and discards their room. Let it assign the
    // new document id while retaining the offline setting for this editor only.
    delete local["template"];
    delete local["docId"];
  }
  return local;
}

// Installed in the head of the editor and presentation before Bento attaches its own file
// shortcuts. The standalone HTML download retains the original runtime's file controls.
export function captureSave(input: Event): boolean {
  const event = input as KeyboardEvent & { target: Element };
  if (event.type === "keydown") {
    if (
      !(event.ctrlKey || event.metaKey) ||
      event.altKey ||
      event.shiftKey ||
      event.key.toLowerCase() !== "s"
    )
      return false;
  } else if (!event.target.closest?.("button")?.querySelector(".ed-dirty")) {
    return false;
  }
  event.preventDefault();
  event.stopImmediatePropagation();
  return true;
}

// The App's own toolbar can hold focus while its workbench is open: its shortcut counts while this
// page is visible and the user is in this workbench's app or window. A key pressed in an app's page
// reaches the App as a copy on its window, inside no element. Its page has seen it already.
// `onRow`: this page's title and buttons stand on the App's top row, outside the window. A menu there
// that was used by mouse leaves the focus on nothing, which is the body.
export function pressedAround(
  event: Event,
  frame: Element | null,
  host: Window,
  onRow = false,
): boolean {
  if (!frame?.getClientRects().length) return false;
  if (host.location.pathname.startsWith("/app/")) return true;
  if (event.target === host) return false;
  if (onRow) {
    if (event.target === host.document.body) return true;
    if ((event.target as Element).closest?.('[data-slot="page-bar-row"]')) return true;
  }
  return !!frame.closest('[role="dialog"], section[aria-label]')?.contains(event.target as Node);
}

export function connectSave(token: string, capture: (event: Event) => boolean, label: string) {
  function save(event: Event) {
    if (!capture(event)) return;
    // Bento commits the active text box and table cell on blur, including the last input.
    const active = document.activeElement as HTMLElement | null;
    if (active?.isContentEditable || active?.matches("input, textarea")) active.blur();
    parent.postMessage({ __slides: 1, token, type: "save" }, "*");
  }
  window.addEventListener("keydown", save, true);
  window.addEventListener("click", save, true);
  // The standalone editor's button describes overwriting a disk file. Here it saves to the desk.
  const decorate = () => {
    const dot = document.querySelector<HTMLElement>(".ed-dirty"),
      button = dot?.closest("button");
    if (!dot || !button) return;
    button.title = dot.title = label;
    button.setAttribute("aria-label", label);
  };
  window.addEventListener("DOMContentLoaded", () => {
    decorate();
    new MutationObserver(decorate).observe(document.body, { subtree: true, childList: true });
  });
}

// Installed in the head of the editor. Bento writes several pictures into a folder it asks for, and a
// sandboxed frame may not ask: without the question each picture is a download.
export function withoutFolders() {
  Object.defineProperty(window, "showDirectoryPicker", { value: undefined });
}

// Installed in the head of the editor and the player. Bento reads its language, its theme and the
// width of its columns from localStorage as it starts, which a frame without an origin does not have.
export function keepSettings(settings: Record<string, string>) {
  const kept = new Map(Object.entries(settings));
  Object.defineProperty(window, "localStorage", {
    value: {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    },
  });
}

// Runs INSIDE the editor frame, next to the Bento app: the only code that touches `window.bento`.
//
// The frame is sandboxed without `allow-same-origin`, so the workbench page cannot reach into
// it; the two talk by messages. This script reports the document whenever the person changed it,
// reports which slide and elements they are on, and loads a document the page hands it. It is
// written to be read as text and placed in the frame's HTML: one function, no imports. `token`
// names this mounting of the editor, so a message from a frame the page has since replaced is
// told apart.
export function bridge(token: string) {
  const bento = () =>
    (
      window as unknown as {
        bento?: {
          doc?: unknown;
          read(): DeckDoc;
          loadDoc(json: string): boolean;
          selection?: string[];
          updates?: { version?: string };
        };
      }
    ).bento!;
  var TAG = "__slides";
  var POLL_MS = 400;
  // A key this long ago: somebody stopped writing, for a moment or for good.
  var PAUSE_MS = 1000;
  var STOPPED_MS = 8000;
  var post = function (message: Record<string, unknown>) {
    message[TAG] = 1;
    message["token"] = token;
    parent.postMessage(message, "*");
  };
  // Everything but the bytes of the pictures: enough to tell that the document changed.
  var signature = function (doc: DeckDoc) {
    var assets = doc.assets || {};
    var sizes = Object.keys(assets)
      .sort()
      .map(function (key) {
        return key + ":" + String(assets[key]).length;
      });
    var rest: Record<string, unknown> = {};
    for (var key in doc) if (key !== "assets") rest[key] = doc[key];
    return JSON.stringify(rest) + "|" + sizes.join(",");
  };
  var ready = function () {
    return !!(bento() && typeof bento().read === "function" && bento().doc);
  };
  var typing = function () {
    var el = document.activeElement as HTMLElement | null;
    return !!(el && (el.isContentEditable || /^(INPUT|TEXTAREA)$/.test(el.tagName)));
  };
  const leaveBox = () => {
    if (typing()) (document.activeElement as HTMLElement).blur();
  };
  var slideIndex = function () {
    var active = document.querySelector(".ed-thumb.active");
    var index = active ? Number(active.getAttribute("data-index")) : 0;
    return isFinite(index) ? index : 0;
  };

  var last: string | null = null;
  var cursor = "";
  var announced = false;

  // The column of settings opens from the page's own row. Bento may draw it anew, open; only a
  // change of the one that was there is the person's.
  let format = false;
  let column: Element | null = null;
  const settle = () => {
    const now = document.querySelector(".ed-props");
    if (!now) return;
    const open = !now.classList.contains("ed-collapsed");
    if (open === format) column = now;
    else if (now === column) {
      format = open;
      post({ type: "format", open });
    } else {
      column = now;
      toggle(".ed-props");
    }
  };

  // In a narrow window Bento takes its columns for drawers over the slide: it starts with them shut,
  // and shuts them at a press beside them or on a slide of the list. Here they stand beside the
  // slide (editor-look.ts).
  const LIST = ".ed-sidebar";
  const isOpen = (name: string) => !document.querySelector(name)?.matches(".ed-collapsed");
  const toggle = (name: string) =>
    document
      .querySelector<HTMLElement>(
        name === LIST
          ? ".ed-sidebar + .ed-resizer .ed-panel-toggle"
          : ".ed-resizer:has(+ .ed-props) .ed-panel-toggle",
      )
      ?.click();
  const keepOpen = (event: Event) => {
    if ((event.target as Element).closest?.(".ed-topbar, .ed-panel-toggle")) return;
    const open = [LIST, ".ed-props"].filter(isOpen);
    setTimeout(() => open.filter((name) => !isOpen(name)).forEach(toggle));
  };
  window.addEventListener("pointerdown", keepOpen, true);
  window.addEventListener("click", keepOpen, true);

  // The list of slides: by the room there is until the person does anything here, then as they last
  // had it, also after Bento has drawn itself anew. Beside the open settings, or in a small window,
  // it would leave the slide at a third of its size: there it starts shut.
  const ROOM_FOR_LIST = 700;
  let used = false;
  for (const type of ["pointerdown", "keydown"])
    window.addEventListener(type, () => (used = true), { capture: true, once: true });
  let list = false;
  let sidebar: Element | null = null;
  const settleList = () => {
    const now = document.querySelector(LIST);
    if (!now) return;
    const settings = format ? (column?.clientWidth ?? 0) : 0;
    if (!used) list = window.innerWidth - settings >= ROOM_FOR_LIST;
    else if (now === sidebar) list = isOpen(LIST);
    sidebar = now;
    if (isOpen(LIST) !== list) toggle(LIST);
  };

  // Bento puts the words of a text box in the document when the box is left. Until then they are
  // told at each pause, in a copy: the box and the caret in it stay as they are.
  let written = 0;
  let told: string | null = null;
  let touched = 0;
  document.addEventListener("input", () => {
    if (typing()) written = Date.now();
  });
  for (const type of ["keydown", "pointerdown", "input"])
    window.addEventListener(type, () => (touched = Date.now()), true);
  const withOpenBox = (doc: DeckDoc): DeckDoc | null => {
    const box = document.querySelector<HTMLElement>(".bento-editing");
    const words = box?.querySelector<HTMLElement>("[contenteditable=true]");
    if (!box || !words) return null;
    // Without a picture dropped into the words: Bento takes it out when the box is left.
    const own = words.cloneNode(true) as HTMLElement;
    for (const picture of own.querySelectorAll("img")) picture.remove();
    const html = own.innerHTML.replace(/\u200B/g, "");
    const copy = JSON.parse(JSON.stringify({ ...doc, assets: null })) as DeckDoc;
    if (doc.assets) copy.assets = doc.assets;
    else delete copy.assets;
    for (const slide of copy.slides)
      for (const element of slide.elements ?? []) {
        if (element.id !== box.dataset["elId"]) continue;
        const { r, c } = words.closest("td")?.dataset ?? {};
        const rows = element["rows"] as { cells: { html: string }[] }[] | undefined;
        const cell = rows?.[Number(r)]?.cells[Number(c)];
        if (cell) cell.html = html;
        else if (element.type === "code") element["content"] = words.innerText;
        else element.html = html;
        return copy;
      }
    return null;
  };

  function tick() {
    if (!ready()) return;
    settle();
    settleList();
    var doc = bento().read();
    var now = signature(doc);
    if (!announced) {
      announced = true;
      last = now;
      post({ type: "ready", doc: doc, version: bento().updates?.version || null });
    } else if (now !== last || (told !== null && !typing())) {
      // Also when a box was left without a change: the page has the copy. And with the words of a
      // box that is still open, where something else changed: the page would lose them again.
      last = now;
      const copy = withOpenBox(doc);
      told = copy && signature(copy);
      post({ type: "changed", doc: copy ?? doc });
    } else if (written > 0 && Date.now() - written > PAUSE_MS) {
      written = 0;
      const copy = withOpenBox(doc);
      const words = copy && signature(copy);
      if (copy && words !== now && words !== told) {
        told = words;
        post({ type: "changed", doc: copy });
      }
    }
    var index = slideIndex();
    var selection = (bento().selection || []).slice(0, 40);
    var at = index + "|" + selection.join(",");
    if (at !== cursor) {
      cursor = at;
      var slide = (doc.slides || [])[index];
      post({
        type: "cursor",
        index: index,
        slideId: slide ? slide.id : null,
        selection: selection,
      });
    }
  }

  // A document from the page replaces the editor's. Not while the person is typing in a text box:
  // replacing the document under a caret throws their sentence away, so it waits for them to
  // leave the box, or to write no more: then the box is left for them, which puts their words in
  // the document first.
  function load(id: number, json: string) {
    if (typing() && Date.now() - touched < STOPPED_MS) {
      post({ type: "waits", id: id });
      setTimeout(function () {
        load(id, json);
      }, 250);
      return;
    }
    leaveBox();
    var before = bento().read();
    const slide = (before.slides || [])[slideIndex()];
    var report = false;
    try {
      report = bento().loadDoc(json);
    } catch (err) {
      report = false;
    }
    var doc = bento().read();
    last = signature(doc);
    // Stay on the slide the person was on, when the new document still has it.
    if (slide) {
      var at = (doc.slides || []).findIndex(function (s) {
        return s.id === slide.id;
      });
      var thumb =
        at >= 0 ? document.querySelector<HTMLElement>('.ed-thumb[data-index="' + at + '"]') : null;
      if (thumb && at !== slideIndex()) thumb.click();
    }
    post({ type: "loaded", id: id, ok: report !== false, before: before, doc: doc });
  }

  // An entry of Bento's save menu, which this page's File menu stands for. Bento fills the menu as it
  // opens, and an entry that is pressed closes it.
  const pressEntry = (words: string) => {
    const menu = document.querySelector<HTMLElement>(".ed-split-caret");
    menu?.click();
    const entries = document.querySelectorAll<HTMLElement>(".ed-save-menu .ed-btn");
    ([...entries].find((entry) => entry.textContent?.startsWith(words)) ?? menu)?.click();
  };
  // Two things stand in Bento's window about itself only, which this page has no button for: the
  // deck's properties, and making its pictures smaller, whose own dialog follows.
  const pressAbout = (only: "properties" | "pictures", done: string) => {
    document.querySelector<HTMLElement>(".ed-logo")?.click();
    const about = document.querySelector<HTMLElement>(".ed-about-overlay");
    if (!about) return;
    about.dataset["only"] = only;
    // A press beside the window is how Bento closes it.
    const close = () => about.click();
    if (only === "pictures") {
      about.querySelector<HTMLElement>(".ed-about-auto > .ed-btn")?.click();
      close();
      return;
    }
    const button = document.createElement("button");
    button.className = "ed-btn ed-btn-primary";
    button.dataset["done"] = "";
    button.textContent = done;
    button.addEventListener("click", close);
    const row = document.createElement("div");
    row.dataset["done"] = "";
    row.style.textAlign = "end";
    row.append(button);
    about.firstElementChild?.append(row);
    about.querySelector("input[type=text]")?.scrollIntoView();
    about.querySelector<HTMLElement>("input[type=text]")?.focus();
  };

  window.addEventListener("message", function (event) {
    var data = event.data;
    if (event.source !== parent || !data || data[TAG] !== 1 || data.token !== token) return;
    if (data.type === "format") {
      format = data.open;
      column = null;
      settle();
    }
    if (data.type === "look") {
      document.getElementById("penguin-look")!.textContent = data.look.css;
      document.documentElement.dataset["theme"] = data.look.theme;
      document.documentElement.style.colorScheme = data.look.theme;
    }
    if (data.type === "press" && ready()) {
      leaveBox();
      if (data.what === "keys") document.querySelector<HTMLElement>(".ed-btn-help")?.click();
      else if (data.words) pressEntry(data.words);
      else pressAbout(data.what, data.done);
      window.focus();
    }
    if (data.type === "load" && ready()) load(data.id, data.json);
    if (data.type === "read" && ready()) {
      leaveBox();
      post({ type: "read", id: data.id, doc: bento().read() });
    }
  });
  tick();
  setInterval(tick, POLL_MS);
  ["pointerup", "keyup", "paste", "drop", "focusout"].forEach(function (name) {
    document.addEventListener(
      name,
      function () {
        setTimeout(tick, 80);
      },
      true,
    );
  });
}
