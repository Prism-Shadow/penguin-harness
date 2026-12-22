// @vitest-environment jsdom
/**
 * When the session list asks for a conversation before it is opened (session-list/ask-ahead.tsx).
 *
 * - A pointer that rests on a row for REST_MS asks once; one that only crosses it, or a row the
 *   list scrolls under it, asks for nothing.
 * - One conversation at a time: resting on another row, leaving, and scrolling drop the answer.
 * - The press asks at the latest, uses the answer a rest already asked for, and keeps it while
 *   the pointer moves on, until the visit took it or PRESSED_MS have passed.
 * - A drag drops it, and so does a pointer that rests for RESTING_MS without a press.
 * - In the list: a finger that scrolls asks for nothing, one that taps does; the conversation on
 *   screen, one still in memory and one of another machine are left alone; the right button is
 *   not a visit.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AskAhead } from "../session-list/ask-ahead";
import { PRESSED_MS, REST_MS, RESTING_MS, createAskAhead } from "../session-list/ask-ahead-pointer";

const visits = vi.hoisted(() => ({ open: [] as string[], asked: [] as string[] }));
vi.mock("@prismshadow/penguin-web/internal", () => ({
  FIRST_READ: { kind: "tail", limit: 20 },
  machineForSession: (id: string) => (id === "remote" ? "m1" : null),
  openVisitAhead: (id: string) => {
    visits.asked.push(id);
    visits.open.push(id);
    return {
      waiting: () => visits.open.includes(id),
      close: () => (visits.open = visits.open.filter((open) => open !== id)),
    };
  },
}));
vi.mock("../chat/use-session-stream", () => ({
  isConversationKept: (id: string) => id === "kept",
}));

/** Conversations asked for and not dropped, with those a visit took. */
function setup() {
  const asked: string[] = [];
  const open = new Set<string>();
  const pointer = createAskAhead((id) => {
    asked.push(id);
    open.add(id);
    return { waiting: () => open.has(id), close: () => open.delete(id) };
  });
  return { asked, open, pointer, taken: (id: string) => open.delete(id) };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("asks for the row the pointer rests on, once, and never for one it crosses", () => {
  const { asked, pointer } = setup();
  pointer.over("a");
  vi.advanceTimersByTime(REST_MS - 1);
  pointer.over("b");
  vi.advanceTimersByTime(REST_MS - 1);
  pointer.over("b");
  expect(asked).toEqual([]);
  vi.advanceTimersByTime(1);
  pointer.over("b");
  vi.advanceTimersByTime(REST_MS);
  expect(asked).toEqual(["b"]);
});

it("asks for nothing while the list scrolls under the pointer", () => {
  const { asked, open, pointer } = setup();
  pointer.over("a");
  vi.advanceTimersByTime(REST_MS / 2);
  pointer.leave();
  vi.advanceTimersByTime(REST_MS * 4);
  expect(asked).toEqual([]);
  pointer.over("a");
  vi.advanceTimersByTime(REST_MS);
  pointer.leave();
  expect(asked).toEqual(["a"]);
  expect(open.size).toBe(0);
});

it("holds one answer at a time", () => {
  const { asked, open, pointer } = setup();
  for (const id of ["a", "b"]) {
    pointer.over(id);
    vi.advanceTimersByTime(REST_MS);
  }
  expect(asked).toEqual(["a", "b"]);
  expect([...open]).toEqual(["b"]);
  pointer.over(null);
  expect(open.size).toBe(0);
});

it("uses the rest's answer for the press, and keeps it for the visit", () => {
  const { asked, open, pointer, taken } = setup();
  pointer.over("a");
  vi.advanceTimersByTime(REST_MS);
  pointer.press("a");
  expect(asked).toEqual(["a"]);
  // On the way to another row: nothing may drop the answer or ask beside it.
  pointer.over("b");
  vi.advanceTimersByTime(REST_MS);
  pointer.leave();
  expect(asked).toEqual(["a"]);
  expect([...open]).toEqual(["a"]);
  taken("a");
  pointer.over("b");
  vi.advanceTimersByTime(REST_MS);
  expect(asked).toEqual(["a", "b"]);
});

it("asks on the press at the latest, and drops a press that led nowhere", () => {
  const { asked, open, pointer } = setup();
  pointer.over("a");
  pointer.press("a");
  expect(asked).toEqual(["a"]);
  pointer.press("b");
  expect(asked).toEqual(["a", "b"]);
  expect([...open]).toEqual(["b"]);
  vi.advanceTimersByTime(PRESSED_MS);
  expect(open.size).toBe(0);
});

it("drops the answer when the press becomes a drag, and when nobody comes", () => {
  const { asked, open, pointer } = setup();
  pointer.press("a");
  pointer.cancel();
  expect(open.size).toBe(0);
  pointer.over("b");
  vi.advanceTimersByTime(REST_MS);
  expect([...open]).toEqual(["b"]);
  vi.advanceTimersByTime(RESTING_MS);
  expect(open.size).toBe(0);
  expect(asked).toEqual(["a", "b"]);
});

describe("in the list", () => {
  let root: Root;
  let scroller: HTMLElement;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    visits.asked = [];
    visits.open = [];
    scroller = document.body.appendChild(document.createElement("div"));
    scroller.dataset.slot = "sidebar-content";
    root = createRoot(scroller);
    const row = (id: string) =>
      createElement(
        "button",
        {
          key: id,
          "data-session-id": id,
          ...(id === "shown" ? { "aria-current": "page" as const } : {}),
        },
        createElement("span", null, id),
      );
    act(() =>
      root.render(
        createElement(
          "div",
          null,
          createElement(AskAhead),
          ["a", "b", "shown", "kept", "remote"].map(row),
        ),
      ),
    );
  });
  afterEach(() => {
    act(() => root.unmount());
    scroller.remove();
  });

  const point = (
    type: string,
    id: string,
    init: { pointerType?: string; button?: number } = {},
  ) => {
    const event = new MouseEvent(type, { bubbles: true, button: init.button ?? 0 });
    Object.defineProperty(event, "pointerType", { value: init.pointerType ?? "mouse" });
    scroller.querySelector(`[data-session-id="${id}"] span`)!.dispatchEvent(event);
  };

  it("asks for the row under the pointer, and lets it go when the list scrolls", () => {
    point("pointermove", "a");
    vi.advanceTimersByTime(REST_MS);
    expect(visits.open).toEqual(["a"]);
    scroller.dispatchEvent(new Event("scroll"));
    expect(visits.open).toEqual([]);
    vi.advanceTimersByTime(REST_MS * 4);
    expect(visits.asked).toEqual(["a"]);
  });

  it("asks on the left button only", () => {
    point("pointerdown", "a", { button: 2 });
    expect(visits.asked).toEqual([]);
    point("pointerdown", "b");
    expect(visits.asked).toEqual(["b"]);
  });

  it("tells a tap from a finger that scrolls", () => {
    const touch = { pointerType: "touch" };
    point("pointerdown", "a", touch);
    point("pointercancel", "a", touch);
    vi.advanceTimersByTime(REST_MS * 4);
    expect(visits.asked).toEqual([]);
    point("pointerdown", "b", touch);
    point("pointerup", "b", touch);
    expect(visits.open).toEqual(["b"]);
  });

  it("leaves alone what is on screen, in memory or on another machine", () => {
    for (const id of ["shown", "kept", "remote"]) {
      point("pointermove", id);
      vi.advanceTimersByTime(REST_MS);
      point("pointerdown", id);
    }
    expect(visits.asked).toEqual([]);
  });
});
