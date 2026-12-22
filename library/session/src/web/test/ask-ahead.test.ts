// @vitest-environment jsdom
/**
 * When the session list asks for a conversation before it is opened (session-list/ask-ahead.tsx).
 *
 * - A pointer that rests on a row for REST_MS asks once; one that only crosses it, or a row the
 *   list scrolls under it, asks for nothing.
 * - One conversation at a time: resting on another row, leaving, and scrolling drop the answer.
 * - The press asks at the latest, uses the answer a rest already asked for, and keeps it while
 *   the pointer moves on, until the visit took it or PRESSED_MS have passed.
 * - A drag drops it.
 * - An answer that got too old while the pointer rested is dropped, and the press asks once more;
 *   one still under way is kept for the press, however long it takes.
 * - In the list: a finger that scrolls asks for nothing, one that taps does; the conversation on
 *   screen, one still in memory and one of another machine are left alone; the right button is
 *   not a visit; a row that goes away under the pointer takes its answer with it.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AskAhead } from "../session-list/ask-ahead";
import { LOOK_MS, PRESSED_MS, REST_MS, createAskAhead } from "../session-list/ask-ahead-pointer";

const visits = vi.hoisted(() => ({ open: [] as string[], asked: [] as string[] }));
vi.mock("@prismshadow/penguin-web/internal", () => ({
  FIRST_READ: { kind: "tail", limit: 20 },
  machineForSession: (id: string) => (id === "remote" ? "m1" : null),
  openVisitAhead: (id: string) => {
    visits.asked.push(id);
    visits.open.push(id);
    return {
      waiting: () => visits.open.includes(id),
      hold: () => undefined,
      close: () => (visits.open = visits.open.filter((open) => open !== id)),
    };
  },
}));
vi.mock("../chat", () => ({
  isConversationKept: (id: string) => id === "kept",
}));

/** Conversations asked for and not dropped, with those a visit took and those that got too old. */
function setup() {
  const asked: string[] = [];
  const held: string[] = [];
  const open = new Set<string>();
  const old = new Set<string>();
  const pointer = createAskAhead((id) => {
    asked.push(id);
    open.add(id);
    old.delete(id);
    return {
      waiting: () => open.has(id) && !old.has(id),
      hold: () => void held.push(id),
      close: () => open.delete(id),
    };
  });
  return {
    asked,
    held,
    open,
    pointer,
    taken: (id: string) => open.delete(id),
    tooOld: (id: string) => old.add(id),
  };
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
  const { asked, held, open, pointer, taken } = setup();
  pointer.over("a");
  vi.advanceTimersByTime(REST_MS);
  expect(held).toEqual([]);
  pointer.press("a");
  expect(asked).toEqual(["a"]);
  expect(held).toEqual(["a"]);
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

it("drops the answer when the press becomes a drag", () => {
  const { open, pointer } = setup();
  pointer.press("a");
  pointer.cancel();
  expect(open.size).toBe(0);
});

it("asks once more on a press that comes too late for the answer", () => {
  const { asked, open, pointer, tooOld } = setup();
  pointer.over("a");
  vi.advanceTimersByTime(REST_MS + LOOK_MS * 40);
  // Still under way: the press takes it.
  expect(asked).toEqual(["a"]);
  expect([...open]).toEqual(["a"]);
  tooOld("a");
  vi.advanceTimersByTime(LOOK_MS);
  expect(open.size).toBe(0);
  vi.advanceTimersByTime(LOOK_MS * 40);
  expect(asked).toEqual(["a"]);
  pointer.press("a");
  expect(asked).toEqual(["a", "a"]);
  expect([...open]).toEqual(["a"]);
  // Too old by the press, but not dropped yet.
  tooOld("a");
  pointer.press("a");
  expect(asked).toEqual(["a", "a", "a"]);
  expect([...open]).toEqual(["a"]);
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
    show(["a", "b", "shown", "kept", "remote"]);
  });
  const show = (ids: string[]) => {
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
    act(() => root.render(createElement("div", null, createElement(AskAhead), ids.map(row))));
  };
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

  it("drops the answer when the row goes away under the pointer", async () => {
    point("pointermove", "a");
    vi.advanceTimersByTime(REST_MS);
    show(["a", "shown"]);
    await Promise.resolve();
    expect(visits.open).toEqual(["a"]);
    show(["shown"]);
    await Promise.resolve();
    expect(visits.open).toEqual([]);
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
