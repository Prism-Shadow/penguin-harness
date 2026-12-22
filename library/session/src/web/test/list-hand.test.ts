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
const typeElsewhere = () =>
  document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }));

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
