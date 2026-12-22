// @vitest-environment jsdom
/**
 * Typing on after the first message was sent from home (type-ahead.ts): what is typed before the
 * conversation's composer is on screen. The change of page itself and real compositions are in
 * packages/web/e2e/home-send-typing.spec.mjs.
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
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { Activity, createElement as h, useRef, useState } from "react";
import {
  composed,
  endTyping,
  holdTyping,
  typingHeld,
  useTypeAhead,
} from "@prismshadow/penguin-library-session/web/chat/type-ahead";
import { mount, run, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";

const SESSION = "session-new";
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

let show: (on: boolean) => void;
function Composer() {
  const root = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState("");
  useTypeAhead(box, root, SESSION, setText);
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
  await unmountAll();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe("typing on after a send from home", () => {
  it("keeps text, caret and focus until the conversation's composer takes them", async () => {
    pointer(false);
    await mount(h(Conversation));
    const saved: string[] = [];
    const home = homeBox("and more");
    home.setSelectionRange(home.value.length - 4, home.value.length - 4);
    holdTyping(home, SESSION, "and more", (text) => saved.push(text));
    expect(typingHeld()).toBe(true);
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
    expect(typingHeld()).toBe(false);
  });

  it("waits for a word being composed", async () => {
    pointer(false);
    await mount(h(Conversation));
    holdTyping(homeBox(""), SESSION, "", () => {});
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
    holdTyping(homeBox(""), SESSION, "", () => {});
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
    holdTyping(homeBox(""), SESSION, "", () => {});
    endTyping((id) => id !== SESSION);
    expect(typingHeld()).toBe(true);
    type(standIn()!, "for later");

    leave();
    expect(typingHeld()).toBe(false);
    expect(document.activeElement).toBe(document.body);
    await run(() => show(true));
    await waitFor(() => composer().value === "for later");
  });

  it("takes no keyboard nobody types on", () => {
    pointer(false);
    const home = homeBox("");
    home.blur();
    holdTyping(home, SESSION, "", () => {});
    expect(standIn()).toBeNull();
    pointer(true);
    holdTyping(homeBox(""), SESSION, "", () => {});
    expect(standIn()).toBeNull();
  });
});
