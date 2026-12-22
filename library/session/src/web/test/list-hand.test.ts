/**
 * @vitest-environment jsdom
 *
 * When the reader has a hand on the sidebar (session-list/list-hand.ts), and when it is gone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { watchHand, type ListHand } from "../session-list/list-hand";

let root: HTMLElement;
let hand: ListHand;
const gone = vi.fn();
const point = (type: string) => root.dispatchEvent(new Event(type));
const press = (init: KeyboardEventInit, on: Element = document.body) =>
  on.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init }));
const typeElsewhere = () => press({ key: "a" });

beforeEach(() => {
  vi.useFakeTimers();
  root = document.body.appendChild(document.createElement("div"));
  root.innerHTML = "<button>One</button>";
  gone.mockClear();
  hand = watchHand(root, gone);
});
afterEach(() => {
  hand.stop();
  root.remove();
  vi.useRealTimers();
});

describe("watchHand", () => {
  it("is on while the pointer is over the list, and a moment longer for a tap's click", () => {
    expect(hand.on).toBe(false);
    point("pointerenter");
    vi.advanceTimersByTime(60_000);
    expect(hand.on).toBe(true);
    point("pointerleave");
    vi.advanceTimersByTime(400);
    expect(hand.on).toBe(true);
    vi.advanceTimersByTime(200);
    expect(hand.on).toBe(false);
    expect(gone).toHaveBeenCalledTimes(1);
  });

  it("stays on for a pointer that only crossed the edge", () => {
    point("pointerenter");
    point("pointerleave");
    vi.advanceTimersByTime(300);
    point("pointermove");
    vi.advanceTimersByTime(5000);
    expect(hand.on).toBe(true);
    point("pointerleave");
    vi.advanceTimersByTime(600);
    expect(hand.on).toBe(false);
  });

  it("takes a pointer left behind for parked once the reader types elsewhere", () => {
    point("pointermove");
    typeElsewhere();
    vi.advanceTimersByTime(600);
    expect(hand.on).toBe(true);
    vi.advanceTimersByTime(2000);
    typeElsewhere();
    vi.advanceTimersByTime(600);
    expect(hand.on).toBe(false);
    point("pointermove");
    expect(hand.on).toBe(true);
  });

  it("is not fooled by a modifier or a shortcut: a click with one held is still to come", () => {
    point("pointermove");
    vi.advanceTimersByTime(2000);
    press({ key: "Meta", metaKey: true });
    press({ key: "Shift", shiftKey: true });
    press({ key: "k", metaKey: true });
    vi.advanceTimersByTime(2000);
    expect(hand.on).toBe(true);
    press({ key: "Process" });
    vi.advanceTimersByTime(600);
    expect(hand.on).toBe(false);
  });

  it("takes typing in the list's own search for no hand on the rows", () => {
    const search = root.appendChild(document.createElement("input"));
    vi.spyOn(search, "matches").mockReturnValue(true);
    search.focus();
    expect(hand.on).toBe(false);
    point("pointermove");
    vi.advanceTimersByTime(2000);
    press({ key: "a" }, search);
    vi.advanceTimersByTime(600);
    expect(hand.on).toBe(false);
  });

  it("stays on through a drag, which takes the pointer's own events away", () => {
    const button = root.querySelector("button")!;
    point("pointermove");
    button.dispatchEvent(new Event("dragstart", { bubbles: true }));
    point("pointerleave");
    vi.advanceTimersByTime(8000);
    expect(hand.on).toBe(true);
    button.dispatchEvent(new Event("dragend", { bubbles: true }));
    vi.advanceTimersByTime(600);
    expect(hand.on).toBe(false);
  });

  it("stays on while a finger scrolls, which ends the pointer's events too", () => {
    const touch = (type: string, fingers: number) =>
      root.dispatchEvent(Object.assign(new Event(type), { touches: { length: fingers } }));
    point("pointerdown");
    touch("touchstart", 1);
    point("pointerleave");
    vi.advanceTimersByTime(3000);
    expect(hand.on).toBe(true);
    touch("touchend", 0);
    vi.advanceTimersByTime(600);
    expect(hand.on).toBe(false);
  });

  it("lets go of a focus left behind once the pointer moves elsewhere", () => {
    // Esc closes a menu and gives the focus back to its button, as the keyboard's.
    const button = root.querySelector("button")!;
    vi.spyOn(button, "matches").mockReturnValue(true);
    button.focus();
    vi.advanceTimersByTime(3000);
    expect(hand.on).toBe(true);
    document.body.dispatchEvent(new Event("pointermove", { bubbles: true }));
    vi.advanceTimersByTime(600);
    expect(hand.on).toBe(false);
    press({ key: "ArrowDown" }, button);
    expect(hand.on).toBe(true);
  });

  it("is on again when the reader comes back from another app with the pointer on the list", () => {
    point("pointermove");
    window.dispatchEvent(new Event("blur"));
    vi.advanceTimersByTime(600);
    expect(hand.on).toBe(false);
    const under = vi.spyOn(root, "matches").mockReturnValue(false);
    window.dispatchEvent(new Event("focus"));
    expect(hand.on).toBe(false);
    under.mockImplementation((selector) => selector === ":hover");
    window.dispatchEvent(new Event("focus"));
    expect(hand.on).toBe(true);
  });

  it("stays on while a menu of the list is open, though the pointer is in the menu", () => {
    const button = root.querySelector("button")!;
    point("pointerenter");
    button.setAttribute("data-popup-open", "");
    point("pointerleave");
    vi.advanceTimersByTime(5000);
    expect(hand.on).toBe(true);
    button.removeAttribute("data-popup-open");
    vi.advanceTimersByTime(1000);
    expect(hand.on).toBe(false);
  });

  it("is on while the keyboard is in the list", () => {
    const button = root.querySelector("button")!;
    const visible = vi.spyOn(button, "matches").mockReturnValue(true);
    button.focus();
    vi.advanceTimersByTime(5000);
    expect(hand.on).toBe(true);
    button.blur();
    vi.advanceTimersByTime(1000);
    expect(hand.on).toBe(false);
    // A click leaves the focus on the row it opened, which holds nothing.
    visible.mockReturnValue(false);
    button.focus();
    expect(hand.on).toBe(false);
  });
});
