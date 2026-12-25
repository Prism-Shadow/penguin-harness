// @vitest-environment jsdom
/**
 * The keys that answer a waiting approval while the focus is elsewhere (approval-keys.ts), on the
 * tool cards themselves, with Alt+Y and Alt+N:
 *
 * - Given a card in view and the focus in the message box, its buttons show the keys and a press
 *   answers it; the focus stays in the box, and typed letters answer nothing.
 * - Given a card that has just appeared, a press in its first 700 ms answers nothing, and its
 *   keys do not show yet.
 * - Given several cards, only the first in view shows the keys and answers; after it is answered
 *   the next one takes them, but not the second press of a double one.
 * - Given the focus in a later card, that one answers.
 * - Given the start of a card above the pane's edge, or the whole card, a press brings it into view
 *   and answers nothing; the next one answers. The same once a lower window has hidden its title.
 * - Given a card taller than its pane, presses bring its start and then its end before one answers.
 * - Given a command longer than its box, it has to be seen to its end; of a file's content the
 *   start does.
 * - Given a card on a page beside the one in front, the keys answer it too, but not before one of
 *   the page in front that shows and has not been seen.
 * - Given the keys of a card do not answer yet, neither do its letters.
 * - Given a dialog lay over the page, the keys come back 700 ms after it is gone.
 * - Given the key is held down, the focus in the app or in an app's page beside it, it answers one
 *   card however many wait; let go and pressed again, it answers the next.
 * - Given the keyboard is on a card's own button, Enter and Space are kept from the browser, which
 *   would press it, for as long as the other keys would answer nothing: they bring what has not been
 *   seen.
 * - Given a click, a tap or a screen reader's press, it answers a card that has stood in view for
 *   700 ms and no other, whatever the card was that stood there before (lib/stood.ts): the second
 *   press of a double one, however slow, never answers the next question, nor the same call asked
 *   again. The buttons look the same all along; the card shows a press that came too early by a
 *   ring, and a click by the focus, too, which stays on the button where the keyboard had it.
 * - Given somebody writing a message, a key that comes too early leaves the focus with the message.
 * - Given text arrives above the card, or the person scrolls, the 700 ms go on; given the buttons
 *   never come to rest, they answer after 2 s.
 * - Given the start of a card is above the edge, a click brings the card into view whole, and the
 *   next one answers; a card taller than its pane is answered by its buttons.
 * - Given the keyboard enters a card whose start is above the edge, the card comes into view whole.
 * - Given no card, the press is left to the browser.
 */
import { act, createElement as h, type ReactElement } from "react";
import { toolCall } from "@prismshadow/amsp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PaneFocus,
  ThemeProvider,
  approvalKey,
  createStreamModel,
  forwardFrameKeys,
  pushMessage,
  type PendingApproval,
  type ToolCallItem,
} from "@prismshadow/penguin-web/internal";
import { ToolApproval } from "@prismshadow/penguin-library-session/web/chat/tool-approval";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

const onApprove = vi.fn(async (_id: string, _decision: "allow" | "deny") => {});

const CALLS: Record<string, readonly [name: string, args: object]> = {
  a: ["exec_command", { cmd: "a" }],
  b: ["exec_command", { cmd: "b" }],
  file: ["write_file", { file_path: "/w/a.txt", content: "line\n".repeat(60) }],
};

/**
 * What a browser would have laid out, which jsdom does not: a pane from the window's top edge down,
 * and in it, 100 px below its start, the cards one under the other, 30 px of buttons at the foot of
 * each. The first box in a card starts 40 px down and is `box` high, its text `text` high; a second
 * one, a file's content, holds more than it shows.
 */
let pane: { height: number; scrolled: number; card: number; box: number; text: number };
const LAID_OUT = { height: 600, scrolled: 0, card: 160, box: 60, text: 60 };

const cards = () => [...document.querySelectorAll<HTMLElement>("[data-slot=confirmation]")];
const texts = "[data-slot=code-block-content]";
function rectOf(el: Element): DOMRect {
  const card = el.closest<HTMLElement>("[data-slot=confirmation]");
  if (!card) return new DOMRect(0, 0, 400, el.matches("[data-pane]") ? pane.height : 0);
  const top = 100 + cards().indexOf(card) * pane.card - pane.scrolled;
  if (el === card) return new DOMRect(0, top, 400, pane.card);
  if (el.matches("[data-slot=confirmation-action]"))
    return new DOMRect(0, top + pane.card - 30, 100, 20);
  return new DOMRect(0, top + 40, 400, el === card.querySelector(texts) ? pane.box : 0);
}
const scrolled = () =>
  act(async () => {
    for (const type of ["scroll", "scrollend"]) document.body.dispatchEvent(new Event(type));
  });

type Shown = { waits: string[]; beside?: string[]; again?: string };
function Page({ waits, beside = [], again = "" }: Shown) {
  const model = createStreamModel();
  const pending = new Map<string, PendingApproval>();
  const ids = [...new Set(["a", "b", ...waits])].sort();
  for (const id of ids) {
    const [name, args] = CALLS[id]!;
    const call = toolCall({ name, arguments: JSON.stringify(args), toolCallId: id });
    pushMessage(model, call);
    if (waits.includes(id))
      pending.set(approvalKey([], id), { id: `question-${id}${again}`, toolCall: call });
  }
  const ctx = { origin: [], pendingApprovals: pending, onApprove, taskRunning: true };
  return h(
    ThemeProvider,
    null,
    h("textarea"),
    h(
      "div",
      { "data-pane": "", style: { overflowY: "auto" } },
      model.items.map((item, at): ReactElement =>
        h(
          PaneFocus.Provider,
          { key: item.id, value: !beside.includes(ids[at]!) },
          h("div", { "data-call": "" }, h(ToolApproval, { item: item as ToolCallItem, ctx })),
        ),
      ),
    ),
  );
}

const box = () => document.querySelector("textarea")!;
const card = (at: number) =>
  document
    .querySelectorAll("[data-call]")
    [at]!.querySelector<HTMLElement>("[data-slot=confirmation]")!;
/** The keys that answer a card now, as its buttons tell them, Deny before Allow. */
const keysOf = (at: number) =>
  [...card(at).querySelectorAll("[data-decision][aria-keyshortcuts]")].map(
    (answer) => answer.getAttribute("aria-keyshortcuts")!.split(" ")[0],
  );
const keyEvent = (type: "keydown" | "keyup", code: string, init: KeyboardEventInit) =>
  new KeyboardEvent(type, {
    code,
    key: code.slice(3).toLowerCase(),
    bubbles: true,
    cancelable: true,
    ...init,
  });
async function press(code: string, init: KeyboardEventInit = { altKey: true }) {
  const event = keyEvent("keydown", code, init);
  await act(async () => void document.activeElement!.dispatchEvent(event));
  await act(async () => void document.activeElement!.dispatchEvent(keyEvent("keyup", code, init)));
  return event.defaultPrevented;
}
/** The document of an app shown beside the conversation, its keys sent on as the app's frame does. */
function appPage(): Document {
  const frame = document.body.appendChild(document.createElement("iframe"));
  forwardFrameKeys(frame);
  return frame.contentDocument!;
}
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  vi.useFakeTimers();
  pane = { ...LAID_OUT };
  stubLocalStorage(memoryStorage());
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  // Every card reports itself once, as it is entered.
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(private seen: (entries: unknown[]) => void) {}
      observe() {
        this.seen([{ isIntersecting: true, intersectionRatio: 1, boundingClientRect: { top: 0 } }]);
      }
      disconnect() {}
    },
  );
  const spy = vi.spyOn(Element.prototype, "getBoundingClientRect");
  spy.mockImplementation(function (this: Element) {
    return rectOf(this);
  });
  const size = (own: number, box: number, first: number) =>
    function (this: Element) {
      if (this.matches("[data-pane]")) return own;
      if (!this.matches(texts)) return 0;
      return this === this.closest("[data-slot=confirmation]")?.querySelector(texts) ? first : box;
    };
  vi.spyOn(Element.prototype, "clientHeight", "get").mockImplementation(function (this: Element) {
    return size(pane.height, 300, pane.box).call(this);
  });
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(function (this: Element) {
    return size(9999, 900, pane.text).call(this);
  });
  Element.prototype.scrollBy = function (this: Element, _x?: unknown, y?: number) {
    pane.scrolled += y ?? 0;
  };
  document.elementFromPoint = (_x, y) => {
    if (y < 0 || y >= pane.height) return null;
    const under = (el: Element) => rectOf(el).top <= y && y < rectOf(el).bottom;
    return cards().find(under) ?? document.body;
  };
});
afterEach(async () => {
  await unmountAll();
  onApprove.mockClear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.querySelector("iframe")?.remove();
});

describe("the approval keys", () => {
  it("answer from the message box, which keeps the focus; typed letters do not", async () => {
    await mount(h(Page, { waits: ["a"] }));
    box().focus();
    await pass(700);
    expect(keysOf(0)).toEqual(["Alt+N", "Alt+Y"]);
    for (const code of ["KeyY", "KeyE", "KeyS"]) await press(code, {});
    expect(onApprove).not.toHaveBeenCalled();
    expect(await press("KeyN")).toBe(true);
    expect(onApprove.mock.calls).toEqual([["a", "deny", [], "question-a"]]);
    expect(document.activeElement).toBe(box());
  });

  it.each([
    ["here", () => document, true],
    ["in an app's page", () => appPage(), true],
    // Another way in could lose the browser's mark on them.
    ["by repeats that don't say so", () => document, false],
  ])("answer once while the key is held down %s", async (_, where, marked) => {
    const page = await mount(h(Page, { waits: ["a", "b"] }));
    const at = where().body;
    const key = (type: "keydown" | "keyup", repeat = false) =>
      act(async () => void at.dispatchEvent(keyEvent(type, "KeyY", { altKey: true, repeat })));
    const heard: boolean[] = [];
    const hear = (event: KeyboardEvent) => void heard.push(event.repeat);
    window.addEventListener("keydown", hear);
    await pass(700);
    await key("keydown");
    await page.rerender(h(Page, { waits: ["b"] }));
    for (let n = 0; n < 40; n++) {
      await pass(90);
      await key("keydown", marked);
    }
    window.removeEventListener("keydown", hear);
    expect(heard).toEqual([false, ...Array<boolean>(40).fill(marked)]);
    expect(onApprove.mock.calls).toEqual([["a", "allow", [], "question-a"]]);
    expect(keysOf(1).length).toBe(2);
    await key("keyup");
    await key("keydown");
    await key("keyup");
    expect(onApprove.mock.calls.at(-1)).toEqual(["b", "allow", [], "question-b"]);
  });

  it("answer nothing in a card's first 700 ms", async () => {
    await mount(h(Page, { waits: ["a"] }));
    await pass(600);
    expect(keysOf(0)).toEqual([]);
    expect(await press("KeyY")).toBe(true);
    expect(onApprove).not.toHaveBeenCalled();
    await pass(100);
    await press("KeyY");
    expect(onApprove.mock.calls).toEqual([["a", "allow", [], "question-a"]]);
  });

  it("answer the first card, then the next, and never both with a double press", async () => {
    const page = await mount(h(Page, { waits: ["a", "b"] }));
    await pass(700);
    expect([keysOf(0).length, keysOf(1).length]).toEqual([2, 0]);
    await press("KeyY");
    await page.rerender(h(Page, { waits: ["b"] }));
    await press("KeyY");
    expect(onApprove.mock.calls).toEqual([["a", "allow", [], "question-a"]]);
    await pass(850);
    expect(keysOf(1).length).toBe(2);
    await press("KeyY");
    expect(onApprove.mock.calls.at(-1)).toEqual(["b", "allow", [], "question-b"]);
  });

  it("answer the card that holds the focus", async () => {
    await mount(h(Page, { waits: ["a", "b"] }));
    await act(async () => card(1).focus());
    await pass(700);
    expect([keysOf(0).length, keysOf(1).length]).toEqual([0, 2]);
    await press("KeyY");
    expect(onApprove.mock.calls).toEqual([["b", "allow", [], "question-b"]]);
  });

  it.each([
    ["only its start is above the edge", 130],
    ["all of it is", 500],
    ["it is below the foot", -600],
  ])("bring a card into view whole, and answer nothing before, when %s", async (_, at) => {
    pane.scrolled = at;
    await mount(h(Page, { waits: ["a"] }));
    await pass(2000);
    expect(keysOf(0)).toEqual([]);
    expect(await press("KeyY")).toBe(true);
    await press("KeyY");
    expect(onApprove).not.toHaveBeenCalled();
    const { top, bottom } = rectOf(cards()[0]!);
    expect(top).toBeGreaterThanOrEqual(0);
    expect(bottom).toBeLessThanOrEqual(pane.height);
    await pass(850);
    expect(keysOf(0).length).toBe(2);
    await press("KeyY");
    expect(onApprove.mock.calls).toEqual([["a", "allow", [], "question-a"]]);
  });

  it("answer nothing once a lower window has hidden the title they had shown", async () => {
    await mount(h(Page, { waits: ["a"] }));
    await pass(700);
    expect(keysOf(0).length).toBe(2);
    // The view stays at its end, as the conversation's does.
    pane.height = 240;
    pane.scrolled = 110;
    await press("KeyY");
    expect(onApprove).not.toHaveBeenCalled();
    expect(rectOf(cards()[0]!).top).toBeGreaterThanOrEqual(0);
    expect(keysOf(0)).toEqual([]);
  });

  it("bring the start and then the end of a card taller than its pane", async () => {
    pane.card = 900;
    pane.scrolled = 400;
    await mount(h(Page, { waits: ["a"] }));
    const presses: number[] = [];
    for (let n = 0; n < 6 && !onApprove.mock.calls.length; n++) {
      await pass(1000);
      await press("KeyY");
      if (!onApprove.mock.calls.length) presses.push(rectOf(cards()[0]!).top);
    }
    const [start, ...on] = presses;
    expect(start).toBeGreaterThanOrEqual(0);
    expect(on.length).toBeGreaterThan(0);
    expect(rectOf(cards()[0]!).bottom).toBeLessThanOrEqual(pane.height);
    expect(onApprove).toHaveBeenCalledTimes(1);
  });

  /** The keyboard's way onto a card's Allow, and whether the browser may press it with a key. */
  const allow = () => cards()[0]!.querySelector<HTMLElement>('[data-decision="allow"]')!;
  const enter = () =>
    act(async () => {
      document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
      allow().focus();
    });
  const pressed = async (key: "Enter" | " ", init?: KeyboardEventInit) => {
    const events = ["keydown", "keyup"].map(
      (type) =>
        new KeyboardEvent(type, { key, code: key, bubbles: true, cancelable: true, ...init }),
    );
    for (const event of events) await act(async () => void allow().dispatchEvent(event));
    return events.every((event) => !event.defaultPrevented);
  };

  it("bring a card the keyboard enters into view whole, then let Enter and Space press", async () => {
    pane.scrolled = 180;
    await mount(h(Page, { waits: ["a"] }));
    await pass(1000);
    await enter();
    const { top, bottom } = rectOf(cards()[0]!);
    expect(top).toBeGreaterThanOrEqual(0);
    expect(bottom).toBeLessThanOrEqual(pane.height);
    expect([await pressed("Enter"), await pressed(" ")]).toEqual([false, false]);
    await pass(700);
    expect([await pressed("Enter"), await pressed(" ")]).toEqual([true, true]);
    // Held down, Enter would press again and again.
    expect(await pressed("Enter", { repeat: true })).toBe(false);
  });

  it("have Enter on the button of a card taller than its pane bring its start and its end first", async () => {
    pane.card = 900;
    pane.scrolled = 400;
    await mount(h(Page, { waits: ["a"] }));
    await pass(1000);
    await enter();
    expect(await pressed("Enter")).toBe(false);
    expect(rectOf(cards()[0]!).top).toBeGreaterThanOrEqual(0);
    let more = 0;
    for (await pass(1000); more < 6 && !(await pressed("Enter")); more++) await pass(1000);
    expect(more).toBeGreaterThan(0);
    expect(more).toBeLessThan(6);
    expect(rectOf(cards()[0]!).bottom).toBeLessThanOrEqual(pane.height);
  });

  it("rest while a dialog lies over the page, and come back after it", async () => {
    await mount(h(Page, { waits: ["a"] }));
    await pass(700);
    expect(keysOf(0).length).toBe(2);
    const page = document.querySelector("[data-pane]")!;
    await act(async () => void page.setAttribute("inert", ""));
    expect(keysOf(0)).toEqual([]);
    await press("KeyY");
    await act(async () => void page.removeAttribute("inert"));
    expect(keysOf(0)).toEqual([]);
    await pass(700);
    expect(keysOf(0).length).toBe(2);
    expect(onApprove).not.toHaveBeenCalled();
  });

  it("answer a command longer than its box once it has been seen to its end", async () => {
    pane.text = 130;
    await mount(h(Page, { waits: ["a"] }));
    const box = cards()[0]!.querySelector<HTMLElement>(texts)!;
    await pass(700);
    expect(keysOf(0)).toEqual([]);
    await press("KeyY");
    expect(box.scrollTop).toBeGreaterThan(0);
    await scrolled();
    await pass(700);
    // Read on by hand, the end counts just the same.
    box.scrollTop = 70;
    await scrolled();
    await pass(600);
    await press("KeyY");
    expect(onApprove).not.toHaveBeenCalled();
    await pass(100);
    expect(keysOf(0).length).toBe(2);
    await press("KeyY");
    expect(onApprove).toHaveBeenCalledTimes(1);
  });

  it("answer a file whose name and first lines have been seen", async () => {
    await mount(h(Page, { waits: ["file"] }));
    await pass(700);
    await press("KeyY");
    expect(onApprove.mock.calls).toEqual([["file", "allow", [], "question-file"]]);
  });

  it("answer a card beside the page in front, after any that page shows", async () => {
    // The one in front has its start above the edge; the one beside it is whole.
    pane.scrolled = 130;
    const page = await mount(h(Page, { waits: ["a", "b"], beside: ["b"] }));
    await pass(700);
    expect([keysOf(0), keysOf(1)]).toEqual([[], []]);
    await press("KeyY");
    expect(onApprove).not.toHaveBeenCalled();
    await pass(850);
    await press("KeyY");
    expect(onApprove.mock.calls).toEqual([["a", "allow", [], "question-a"]]);

    await page.rerender(h(Page, { waits: ["b"], beside: ["b"] }));
    await press("KeyY");
    expect(onApprove).toHaveBeenCalledTimes(1);
    await pass(850);
    await press("KeyY");
    expect(onApprove.mock.calls.at(-1)).toEqual(["b", "allow", [], "question-b"]);
  });

  it("answer no letter either while the start of the card is out of view", async () => {
    // Too tall to come into view whole as the keyboard enters it.
    pane.card = 900;
    pane.scrolled = 400;
    await mount(h(Page, { waits: ["a"] }));
    await enter();
    await pass(1000);
    await press("KeyY", {});
    expect(onApprove).not.toHaveBeenCalled();
    Object.assign(pane, LAID_OUT);
    await scrolled();
    await pass(850);
    await press("KeyY", {});
    expect(onApprove.mock.calls).toEqual([["a", "allow", [], "question-a"]]);
  });

  it("are the browser's while nothing waits", async () => {
    await mount(h(Page, { waits: [] }));
    box().focus();
    expect(await press("KeyY")).toBe(false);
  });
});

describe("a press on the buttons", () => {
  const button = (decision = "allow") =>
    cards()[0]?.querySelector<HTMLElement>(`[data-decision="${decision}"]`);
  /** Presses what lies where the first card's button is, whatever card that is now. */
  const pressThere = (decision?: "allow" | "deny") =>
    act(async () => void button(decision)?.click());
  const isRinged = () => cards()[0]!.hasAttribute("data-early");
  const look = () => {
    const { className, disabled, ariaDisabled } = button() as HTMLButtonElement;
    return [className, disabled, ariaDisabled];
  };

  // The low one shows the end of the page, as a conversation does.
  const PANES = { low: { height: 140, scrolled: 120 }, narrow: { card: 420 }, wide: {} };
  const twice = Object.keys(PANES).flatMap((size) =>
    [0, 100, 300].flatMap((after) =>
      [100, 250, 400, 450, 600, 800].map(
        (gap) => [size as keyof typeof PANES, after, gap] as const,
      ),
    ),
  );
  it.each(twice)(
    "answers one question in a %s window, the next one %i ms after it and the second press after %i",
    async (size, after, gap) => {
      Object.assign(pane, PANES[size]);
      const page = await mount(h(Page, { waits: ["a"] }));
      await pass(1000);
      await pressThere();
      expect(onApprove.mock.calls).toEqual([["a", "allow", [], "question-a"]]);
      await page.rerender(h(Page, { waits: [] }));
      await pass(Math.min(after, gap));
      await page.rerender(h(Page, { waits: ["b"] }));
      await pass(Math.max(0, gap - after));
      await pressThere();
      // Only a question that has stood for its time takes the press.
      expect(onApprove).toHaveBeenCalledTimes(gap - after >= 700 ? 2 : 1);
    },
  );

  it.each(["allow", "deny"] as const)(
    "%s decides nothing before the card has stood 700 ms, which it shows, and looks the same all along",
    async (decision) => {
      await mount(h(Page, { waits: ["a"] }));
      box().focus();
      const before = look();
      await pass(600);
      expect(isRinged()).toBe(false);
      await pressThere(decision);
      expect(onApprove).not.toHaveBeenCalled();
      expect(isRinged()).toBe(true);
      expect(document.activeElement).toBe(cards()[0]);
      expect(look()).toEqual(before);
      await pass(100);
      expect(look()).toEqual(before);
      await pressThere(decision);
      expect(onApprove.mock.calls).toEqual([["a", decision, [], "question-a"]]);
    },
  );

  it("leaves the focus with the message being written when a key comes too early", async () => {
    await mount(h(Page, { waits: ["a"] }));
    box().focus();
    await pass(300);
    await press("KeyY");
    expect(onApprove).not.toHaveBeenCalled();
    expect(isRinged()).toBe(true);
    expect(document.activeElement).toBe(box());
  });

  it("leaves the keyboard on the button it was on when a press comes too early", async () => {
    await mount(h(Page, { waits: ["a"] }));
    button()!.focus();
    await pass(300);
    await pressThere();
    expect(isRinged()).toBe(true);
    await pass(1000);
    expect(isRinged()).toBe(false);
    expect(document.activeElement).toBe(button());
  });

  it("does not answer the same call asked again in the same place", async () => {
    const page = await mount(h(Page, { waits: ["a"] }));
    await pass(2000);
    await page.rerender(h(Page, { waits: ["a"], again: "-again" }));
    await pressThere();
    expect(onApprove).not.toHaveBeenCalled();
    await pass(700);
    // The same question told anew, as after a reconnect, has stood all the while.
    await page.rerender(h(Page, { waits: ["a"], again: "-again" }));
    await pressThere();
    expect(onApprove.mock.calls).toEqual([["a", "allow", [], "question-a-again"]]);
  });

  it("does not answer a card that has waited long, and has just moved under the pointer", async () => {
    const page = await mount(h(Page, { waits: ["a", "b"] }));
    await pass(5000);
    await pressThere();
    await page.rerender(h(Page, { waits: ["b"] }));
    await pass(400);
    await pressThere();
    expect(onApprove.mock.calls).toEqual([["a", "allow", [], "question-a"]]);
    await pass(800);
    await pressThere();
    expect(onApprove.mock.calls.at(-1)).toEqual(["b", "allow", [], "question-b"]);
  });

  it("does not answer a card right after what lay over its buttons is gone", async () => {
    await mount(h(Page, { waits: ["a"] }));
    const { elementFromPoint } = document;
    document.elementFromPoint = () => document.body;
    await pass(2000);
    document.elementFromPoint = elementFromPoint;
    await pass(300);
    await pressThere();
    expect(onApprove).not.toHaveBeenCalled();
    await pass(900);
    await pressThere();
    expect(onApprove).toHaveBeenCalledTimes(1);
  });

  it("answers a card that never comes to rest, each question after its own 2 s", async () => {
    const page = await mount(h(Page, { waits: ["a"] }));
    // Something below it grows, a line every 200 ms, and pushes it up.
    const answeredAfter = async () => {
      for (let at = 200; at <= 20_000; at += 200) {
        pane.scrolled = (at / 10) % 100;
        await pass(200);
        await pressThere();
        if (onApprove.mock.calls.length > 0) return at;
      }
      return Infinity;
    };
    for (const again of ["", "-again"]) {
      await page.rerender(h(Page, { waits: ["a"], again }));
      const after = await answeredAfter();
      expect(after).toBeGreaterThanOrEqual(2000);
      expect(after).toBeLessThanOrEqual(2600);
      onApprove.mockClear();
    }
  });

  it("answers after 700 ms while text arrives above, which the page scrolls on for", async () => {
    await mount(h(Page, { waits: ["a"] }));
    const text = setInterval(() => {
      pane.scrolled -= 20;
      requestAnimationFrame(() => (pane.scrolled += 20));
    }, 30);
    await pass(705);
    await pressThere();
    clearInterval(text);
    expect(onApprove).toHaveBeenCalledTimes(1);
  });

  it("answers right after the person has scrolled a card that has stood", async () => {
    pane.scrolled = 60;
    await mount(h(Page, { waits: ["a"] }));
    await pass(1000);
    window.dispatchEvent(new WheelEvent("wheel"));
    pane.scrolled = 0;
    await pass(150);
    await pressThere();
    expect(onApprove).toHaveBeenCalledTimes(1);
  });

  it("brings a card that begins above the edge into view first, and does so once", async () => {
    pane.scrolled = 180;
    await mount(h(Page, { waits: ["a"] }));
    await pass(1000);
    await pressThere();
    expect(onApprove).not.toHaveBeenCalled();
    expect(rectOf(cards()[0]!).top).toBeGreaterThanOrEqual(0);
    // Whatever takes it away again, it can be answered.
    pane.scrolled = 180;
    await pass(1000);
    await pressThere();
    expect(onApprove.mock.calls).toEqual([["a", "allow", [], "question-a"]]);
  });

  it("answers a card taller than its pane by its buttons", async () => {
    pane.card = 900;
    pane.scrolled = 400;
    await mount(h(Page, { waits: ["a"] }));
    await pass(1000);
    await pressThere();
    expect(onApprove.mock.calls).toEqual([["a", "allow", [], "question-a"]]);
  });
});
