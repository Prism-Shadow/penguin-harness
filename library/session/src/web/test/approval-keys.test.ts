// @vitest-environment jsdom
/**
 * The keys that answer a waiting approval while the focus is elsewhere (approval-keys.ts), on the
 * tool cards themselves, with Alt+Y and Alt+N.
 */
import { act, createElement as h, type ReactElement } from "react";
import { toolCall } from "@prismshadow/amsp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PaneFocus,
  ThemeProvider,
  approvalKey,
  createStreamModel,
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

  it("answer nothing more while they are held down, however long the next card has stood", async () => {
    const page = await mount(h(Page, { waits: ["a", "b"] }));
    await pass(700);
    // As an app's page beside the conversation hands them on: nothing marks a repeat there.
    const down = () =>
      act(async () => {
        document.activeElement!.dispatchEvent(keyEvent("keydown", "KeyY", { altKey: true }));
      });
    await down();
    await page.rerender(h(Page, { waits: ["b"] }));
    await pass(1000);
    expect(keysOf(1).length).toBe(2);
    await down();
    expect(onApprove.mock.calls).toEqual([["a", "allow", [], "question-a"]]);
    await act(async () => void window.dispatchEvent(keyEvent("keyup", "KeyY", {})));
    await press("KeyY");
    expect(onApprove.mock.calls.at(-1)).toEqual(["b", "allow", [], "question-b"]);
  });

  it("wait again on a card they come back to, which had been seen whole", async () => {
    await mount(h(Page, { waits: ["a", "b"] }));
    await pass(700);
    expect(keysOf(0).length).toBe(2);
    await act(async () => card(1).querySelector<HTMLElement>("[data-decision]")!.focus());
    await pass(700);
    expect([keysOf(0).length, keysOf(1).length]).toEqual([0, 2]);
    await act(async () => box().focus());
    await press("KeyY");
    expect(onApprove).not.toHaveBeenCalled();
    await pass(700);
    await press("KeyY");
    expect(onApprove.mock.calls).toEqual([["a", "allow", [], "question-a"]]);
  });

  it.each(["KeyY", "KeyN"])("do not answer the same call asked again (%s)", async (key) => {
    const page = await mount(h(Page, { waits: ["a"] }));
    await pass(2000);
    await press(key);
    await page.rerender(h(Page, { waits: ["a"], again: "-again" }));
    await press(key);
    expect(onApprove.mock.calls.map((call) => call.at(-1))).toEqual(["question-a"]);
    await pass(700);
    await press(key);
    expect(onApprove.mock.calls.map((call) => call.at(-1))).toEqual([
      "question-a",
      "question-a-again",
    ]);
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

  it.each(["allow", "deny"] as const)("does not %s the same call asked again there", async (as) => {
    const page = await mount(h(Page, { waits: ["a"] }));
    await pass(2000);
    await page.rerender(h(Page, { waits: ["a"], again: "-again" }));
    await pressThere(as);
    expect(onApprove).not.toHaveBeenCalled();
    await pass(700);
    // The same question told anew, as after a reconnect, has stood all the while.
    await page.rerender(h(Page, { waits: ["a"], again: "-again" }));
    await pressThere(as);
    expect(onApprove.mock.calls).toEqual([["a", as, [], "question-a-again"]]);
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
});
