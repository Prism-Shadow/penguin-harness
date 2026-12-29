/**
 * A thing moved by hand, as the kit's `useDrag` hears it: a press, moves that every element on the
 * page may lie under, and a release. jsdom lays nothing out, so a suite says where things stand
 * ({@link layRow}) and what lies under the pointer ({@link carry}).
 */
import { act } from "react";

import { settle } from "./dom";

let at = { x: 0, y: 0 };

async function pointer(type: string, on: EventTarget, x: number, y: number): Promise<void> {
  at = { x, y };
  const init: PointerEventInit = {
    bubbles: true,
    cancelable: true,
    pointerId: 1,
    isPrimary: true,
    pointerType: "mouse",
    buttons: type === "pointerup" ? 0 : 1,
    clientX: x,
    clientY: y,
  };
  await act(async () => {
    on.dispatchEvent(new PointerEvent(type, init));
    // The click a browser makes of a release, in the same task. `useDrag` swallows it; without it,
    // it would swallow the next one the suite sends, in a later case too.
    if (type === "pointerup") document.body.dispatchEvent(new MouseEvent("click", init));
  });
}

/** Presses on `thing`; {@link carry} takes it along. */
export const take = (thing: Element, x = 10, y = 50) => pointer("pointerdown", thing, x, y);

/** Moves what is in the hand to a point where `under` is the topmost element. */
export async function carry(under: Element, x: number, y = 50): Promise<void> {
  document.elementsFromPoint = () => [under];
  await pointer("pointermove", window, x, y);
}

export async function letGo(): Promise<void> {
  await pointer("pointerup", window, at.x, at.y);
  await settle();
}

/** Lays things out in one row, each 100 px wide and high, with 12 px between them. */
export function layRow(things: Iterable<Element>): void {
  [...things].forEach((thing, i) => {
    thing.getBoundingClientRect = () => new DOMRect(i * 112, 0, 100, 100);
  });
}
