// @vitest-environment jsdom
/**
 * Typing on while the next conversation is on its way (type-ahead.ts): what is typed before its
 * composer is on screen. The change of page itself and real compositions are in
 * packages/web/e2e/home-send-typing.spec.mjs and switch-steady.spec.mjs.
 *
 * - Given text written after the sent message, the stand-in starts with it, the caret where it
 *   was; every change is saved; when the composer comes on screen it has the text, the caret and
 *   the focus, and the stand-in is gone.
 * - Given a word being composed when the composer comes on screen, it takes over only once the
 *   word is committed.
 * - Given the person clicked elsewhere meanwhile, the composer gets the text and not the focus.
 * - Given the person moved on to another page before the composer was on screen, or its history
 *   could not be read, nothing out of sight has the keyboard any more, and the composer still gets
 *   the text once it is on screen. Moving to the conversation itself changes nothing.
 * - Given the person was not typing in home's box, or the primary pointer is a finger, nothing
 *   takes the keyboard.
 *
 * - An Enter in the stand-in sends its words as soon as the composer can, once. Given the person
 *   went elsewhere and comes back, the words are there once.
 *
 * And for a conversation that was asked for:
 * - The words join the draft its composer has, at the caret. An Enter after them sends them there,
 *   once, and what follows stays in the box. With a draft that was there already nothing goes.
 *   With no words, what was selected in it still is.
 * - Given a word being composed when the composer comes on screen, it is committed whole first.
 * - Given a menu is open when the composer comes on screen, whether it has the focus yet or not, the
 *   composer leaves the keyboard alone. As the menu closes, the composer has words and focus. A
 *   message sent with Enter before the menu opened goes out at once.
 * - The stand-in has the keyboard at the click; where the box lies is read after the next frame.
 * - Given the person went elsewhere after the Enter, nothing is sent when they come back: the words
 *   are in the box.
 * - Given the row of the conversation on screen is clicked, right after another's too, its own box
 *   has the keyboard. Pressed with a key, the row keeps it.
 * - The box of the page that was left gives the keyboard up. A field outside the pages, a dialog
 *   and a conversation that is on screen already keep it, and so does everything where the primary
 *   pointer is a finger. A menu keeps it while it is open, and not while it fades out.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { Activity, createElement as h, useRef, useState } from "react";
import {
  composed,
  endTyping,
  holdTyping,
  holdWords,
  typeInto,
  useTypeAhead,
} from "@prismshadow/penguin-library-session/web/chat/type-ahead";
import type { HeldDraft } from "@prismshadow/penguin-library-session/web/chat/session-box-draft";
import { mount, run, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";

const SESSION = "session-new";
/** The Session's draft, of which only its saves matter here (draft-words-elsewhere.test.ts). */
const draftSaving = (save: (text: string) => unknown) => ({ save }) as unknown as HeldDraft;
const standIn = () => document.querySelector<HTMLTextAreaElement>("textarea[data-next-message]");

function pointer(coarse: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: coarse && query.includes("coarse"),
    addEventListener() {},
    removeEventListener() {},
  }));
}

/** Home's box, holding the sent message and `more`, the caret at the end, focused. */
function homeBox(more: string) {
  const box = document.createElement("textarea");
  box.value = `sent ${more}`;
  document.body.append(box);
  box.focus();
  box.setSelectionRange(box.value.length, box.value.length);
  return box;
}

/** The person's input into `box`: the text it has afterwards. */
function type(box: HTMLTextAreaElement, value: string) {
  box.value = value;
  box.dispatchEvent(new Event("input", { bubbles: true }));
}

/** A key pressed in `box`. */
const key = (box: HTMLElement, key: string, more: KeyboardEventInit = {}) =>
  box.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more }),
  );

let show: (on: boolean) => void;
/** The composer's draft before anything is handed over, and what it sent. */
let draft = "";
let sent: string[] = [];
/** Every text the hand-over gave it. */
let given: string[] = [];
function Composer() {
  const root = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(draft);
  const now = useRef({ isEmpty: true, send() {} });
  now.current = {
    isEmpty: text === "",
    // The message stands in the box until the server has it; what was typed after it stays.
    send() {
      sent.push(text);
      setTimeout(() => setText((now) => now.slice(text.length)));
    },
  };
  useTypeAhead(box, root, SESSION, (text) => (given.push(text), setText(text)), now);
  return h(
    "div",
    { ref: root },
    h("textarea", { ref: box, id: "composer", value: text, onChange: () => {} }),
  );
}
/** A conversation whose composer is not drawn until `show(true)`, as while its history loads. */
function Conversation() {
  const [on, setOn] = useState(false);
  show = setOn;
  return h(Activity, { mode: on ? "visible" : "hidden", children: h(Composer) });
}
const composer = () => document.querySelector<HTMLTextAreaElement>("#composer")!;

afterEach(async () => {
  endTyping(() => true);
  draft = "";
  sent = [];
  given = [];
  await unmountAll();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("typing on after a send from home", () => {
  it("keeps text, caret and focus until the conversation's composer takes them", async () => {
    pointer(false);
    await mount(h(Conversation));
    const saved: string[] = [];
    const home = homeBox("and more");
    home.setSelectionRange(home.value.length - 4, home.value.length - 4);
    holdTyping(
      home,
      SESSION,
      "and more",
      draftSaving((text) => saved.push(text)),
    );
    expect(document.activeElement).toBe(standIn());
    expect(standIn()!.value).toBe("and more");
    expect(standIn()!.selectionStart).toBe("and ".length);

    type(standIn()!, "and one more");
    standIn()!.setSelectionRange(7, 7);
    expect(saved).toEqual(["and one more"]);
    expect(composer().value).toBe("");

    await run(() => show(true));
    await waitFor(() => composer().value === "and one more");
    expect(document.activeElement).toBe(composer());
    expect(composer().selectionStart).toBe(7);
    expect(standIn()).toBeNull();
  });

  it("sends what is typed after it with an Enter, once the composer can", async () => {
    pointer(false);
    await mount(h(Conversation));
    const saved: string[] = [];
    holdTyping(
      homeBox("and more"),
      SESSION,
      "and more",
      draftSaving((text) => saved.push(text)),
    );
    key(standIn()!, "Enter");
    type(standIn()!, "and then");
    expect(saved).toEqual(["and more\nand then"]);
    await run(() => show(true));
    await waitFor(() => composer().value === "and then");
    expect(sent).toEqual(["and more"]);
    expect(document.activeElement).toBe(composer());
  });

  it("has the words once when the person comes back to the conversation", async () => {
    pointer(false);
    // The composer starts with what was saved as the Session's draft: the same words.
    draft = "and more";
    await mount(h(Conversation));
    holdTyping(
      homeBox("and more"),
      SESSION,
      "and more",
      draftSaving(() => {}),
    );
    endTyping(() => true);
    holdWords(SESSION);
    expect(standIn()!.value).toBe("and more");
    type(standIn()!, "and more!");
    await run(() => show(true));
    await waitFor(() => composer().value === "and more!");
    // Never empty in between: that would be a draft the person deleted.
    expect(given).toEqual(["and more!"]);
    expect(sent).toEqual([]);
  });

  it("waits for a word being composed", async () => {
    pointer(false);
    await mount(h(Conversation));
    holdTyping(
      homeBox(""),
      SESSION,
      "",
      draftSaving(() => {}),
    );
    const box = standIn()!;
    box.dispatchEvent(new Event("compositionstart"));
    type(box, "ni hao");
    await run(() => show(true));
    let done = false;
    void composed(box).then(() => (done = true));
    await run(() => {});
    expect(done).toBe(false);
    expect(composer().value).toBe("");
    expect(document.activeElement).toBe(box);

    type(box, "你好");
    box.dispatchEvent(new Event("compositionend"));
    await waitFor(() => composer().value === "你好");
    expect(document.activeElement).toBe(composer());
  });

  it("leaves the focus where the person clicked meanwhile", async () => {
    pointer(false);
    await mount(h(Conversation));
    holdTyping(
      homeBox(""),
      SESSION,
      "",
      draftSaving(() => {}),
    );
    type(standIn()!, "for later");
    const elsewhere = document.body.appendChild(document.createElement("button"));
    elsewhere.focus();
    await run(() => show(true));
    await waitFor(() => composer().value === "for later");
    expect(document.activeElement).toBe(elsewhere);
  });

  it.each([
    ["another page is opened", () => endTyping(() => true)],
    ["another conversation is opened", () => endTyping((id) => id !== "session-other")],
    ["the history could not be read", () => endTyping((id) => id === SESSION)],
  ])("gives the keyboard up when %s, and keeps the text", async (_, leave) => {
    pointer(false);
    await mount(h(Conversation));
    holdTyping(
      homeBox(""),
      SESSION,
      "",
      draftSaving(() => {}),
    );
    endTyping((id) => id !== SESSION);
    expect(document.activeElement).toBe(standIn());
    type(standIn()!, "for later");

    leave();
    expect(document.activeElement).toBe(document.body);
    await run(() => show(true));
    await waitFor(() => composer().value === "for later");
  });

  it("takes no keyboard nobody types on", () => {
    pointer(false);
    const home = homeBox("");
    home.blur();
    holdTyping(
      home,
      SESSION,
      "",
      draftSaving(() => {}),
    );
    expect(standIn()).toBeNull();
    pointer(true);
    holdTyping(
      homeBox(""),
      SESSION,
      "",
      draftSaving(() => {}),
    );
    expect(standIn()).toBeNull();
  });
});

describe("typing on for a conversation that was asked for", () => {
  /** The box of a page of the workspace, focused. */
  function pagesBox(id: string, shown: boolean) {
    const page = document.body.appendChild(document.createElement("div"));
    page.dataset.workspacePage = `chat:${id}`;
    if (shown) page.dataset.pane = "full";
    const box = page.appendChild(document.createElement("textarea"));
    box.focus();
    return box;
  }

  it("adds the words to the draft that is there, at its caret", async () => {
    pointer(false);
    draft = "before  after";
    await mount(h(Conversation));
    composer().setSelectionRange(7, 7);
    pagesBox("left", true);
    holdWords(SESSION);
    expect(document.activeElement).toBe(standIn());
    type(standIn()!, "words");
    key(standIn()!, "Enter");
    await run(() => show(true));
    await waitFor(() => composer().value === "before words after");
    expect(document.activeElement).toBe(composer());
    expect(composer().selectionStart).toBe("before words".length);
    expect(standIn()).toBeNull();
    expect(sent).toEqual([]);
  });

  it("leaves the selection as it was when nothing was typed", async () => {
    pointer(false);
    draft = "before after";
    await mount(h(Conversation));
    composer().setSelectionRange(2, 6, "backward");
    pagesBox("left", true);
    holdWords(SESSION);
    await run(() => show(true));
    await waitFor(() => document.activeElement === composer());
    const { selectionStart, selectionEnd, selectionDirection } = composer();
    expect([selectionStart, selectionEnd, selectionDirection]).toEqual([2, 6, "backward"]);
  });

  it("sends what stood before the first Enter, once, and keeps the rest", async () => {
    pointer(false);
    await mount(h(Conversation));
    holdWords(SESSION);
    key(standIn()!, "Enter");
    type(standIn()!, "the message");
    key(standIn()!, "Enter", { shiftKey: true });
    expect(standIn()!.value).toBe("the message");
    key(standIn()!, "Enter");
    key(standIn()!, "Enter", { repeat: true });
    type(standIn()!, "and more");
    key(standIn()!, "Enter");
    await run(() => show(true));
    await waitFor(() => composer().value === "and more");
    expect(sent).toEqual(["the message"]);
  });

  it("waits for a word being composed", async () => {
    pointer(false);
    await mount(h(Conversation));
    holdWords(SESSION);
    const box = standIn()!;
    box.dispatchEvent(new Event("compositionstart"));
    type(box, "ni hao");
    key(box, "Enter", { isComposing: true });
    await run(() => show(true));
    expect(document.activeElement).toBe(box);
    expect(composer().value).toBe("");
    type(box, "你好");
    box.dispatchEvent(new Event("compositionend"));
    await waitFor(() => composer().value === "你好");
    expect(document.activeElement).toBe(composer());
    expect(sent).toEqual([]);
  });

  it.each([false, true])("waits for a menu to close (it has the focus: %s)", async (hasFocus) => {
    pointer(false);
    await mount(h(Conversation));
    pagesBox("left", true);
    holdWords(SESSION);
    type(standIn()!, "and");
    // As the kit marks one: open at once, focused a frame later.
    const menu = document.body.appendChild(document.createElement("div"));
    menu.innerHTML = '<div role="menu" data-slot="context-menu-content" data-open tabindex="-1">';
    const popup = menu.firstElementChild as HTMLElement;
    if (hasFocus) popup.focus();
    const holder = document.activeElement;
    await run(() => show(true));
    await run(() => new Promise((done) => setTimeout(done, 20)));
    expect(document.activeElement).toBe(holder);
    expect(composer().value).toBe("");

    popup.removeAttribute("data-open");
    if (hasFocus) queueMicrotask(() => standIn()!.focus());
    await waitFor(() => standIn() === null);
    expect(composer().value).toBe("and");
    expect(document.activeElement).toBe(composer());
  });

  it("sends the message while a menu is open", async () => {
    pointer(false);
    await mount(h(Conversation));
    pagesBox("left", true);
    holdWords(SESSION);
    type(standIn()!, "the message");
    key(standIn()!, "Enter");
    const menu = document.body.appendChild(document.createElement("div"));
    menu.innerHTML = '<div role="menu" data-slot="context-menu-content" data-open tabindex="-1">';
    const popup = menu.firstElementChild as HTMLElement;
    popup.focus();
    await run(() => show(true));
    await waitFor(() => sent.length > 0);
    expect(sent).toEqual(["the message"]);
    expect(document.activeElement).toBe(popup);
  });

  it("sends nothing late: the words wait in the box of a conversation come back to", async () => {
    pointer(false);
    await mount(h(Conversation));
    holdWords(SESSION);
    type(standIn()!, "the message");
    key(standIn()!, "Enter");
    endTyping((id) => id !== "session-other");
    expect(document.activeElement).toBe(document.body);
    holdWords(SESSION);
    expect(standIn()!.value).toBe("the message");
    await run(() => show(true));
    await waitFor(() => composer().value === "the message");
    expect(sent).toEqual([]);
  });

  it("has the keyboard at once, and its place once the click's frame is painted", async () => {
    pointer(false);
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => frames.push(fn));
    document.body.innerHTML =
      '<div data-pane><div data-slot="composer"><textarea aria-label="Message"></textarea></div></div>';
    const left = document.querySelector("textarea")!;
    const rect = vi
      .spyOn(left, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(40, 600, 500, 60));
    holdWords(SESSION);
    expect(document.activeElement).toBe(standIn());
    expect(standIn()!.getAttribute("aria-label")).toBe("Message");
    expect(rect).not.toHaveBeenCalled();
    frames.forEach((fn) => fn(0));
    expect(rect).not.toHaveBeenCalled();
    await waitFor(() => standIn()!.style.left === "40px");
    expect(standIn()!.style.top).toBe("600px");
  });

  it("goes to the conversation on screen when its row is pressed right after another's", () => {
    pointer(false);
    document.body.innerHTML = `<div data-pane data-workspace-page="chat:${SESSION}"><div data-slot="composer"><textarea></textarea></div></div><button></button>`;
    const box = document.querySelector("textarea")!;
    const rowOf = document.querySelector("button")!;
    vi.spyOn(rowOf, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
    const byKey = vi.spyOn(rowOf, "matches").mockReturnValue(false);
    // With the keyboard on the row, and where a press leaves it with the other's stand-in.
    typeInto("another");
    rowOf.focus();
    typeInto(SESSION);
    expect(document.activeElement).toBe(box);
    typeInto("another");
    expect(document.activeElement).toBe(standIn());
    typeInto(SESSION);
    expect(document.activeElement).toBe(box);
    // Pressed with a key, it keeps the keyboard.
    byKey.mockReturnValue(true);
    rowOf.focus();
    typeInto(SESSION);
    expect(document.activeElement).toBe(rowOf);
  });

  it("takes the keyboard from nobody but the page that was left", () => {
    pointer(false);
    // jsdom draws nothing, and what is not drawn holds no keyboard.
    vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
    const field = document.body.appendChild(document.createElement("input"));
    field.focus();
    holdWords(SESSION);
    expect(document.activeElement).toBe(field);
    const dialog = document.body.appendChild(document.createElement("div"));
    dialog.setAttribute("role", "dialog");
    const inDialog = dialog.appendChild(document.createElement("button"));
    inDialog.focus();
    holdWords(SESSION);
    expect(document.activeElement).toBe(inDialog);
    dialog.remove();
    const menu = document.body.appendChild(document.createElement("div"));
    menu.setAttribute("role", "menu");
    menu.dataset.slot = "dropdown-menu-content";
    menu.dataset.open = "";
    const entry = menu.appendChild(document.createElement("button"));
    entry.focus();
    holdWords(SESSION);
    expect(document.activeElement).toBe(entry);
    delete menu.dataset.open;
    menu.dataset.closed = "";
    holdWords(SESSION);
    expect(document.activeElement).toBe(standIn());
    standIn()!.remove();
    const here = pagesBox(SESSION, true);
    holdWords(SESSION);
    expect(document.activeElement).toBe(here);
    here.parentElement!.remove();
    pointer(true);
    const left = pagesBox("left", true);
    holdWords(SESSION);
    expect(document.activeElement).toBe(left);
    pointer(false);
    holdWords(SESSION);
    expect(document.activeElement).toBe(standIn());
  });
});
