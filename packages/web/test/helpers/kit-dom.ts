/**
 * What jsdom lacks for the kit's parts: a Tooltip's hint is read by resting a pointer on its
 * trigger, and a FloatingBall draws its ball only in an area with a size, which jsdom never lays
 * out — `sizeFloatingBalls` gives every ball's area one.
 */
import { act } from "react";
import { run, settle } from "./dom";

/** Where the pointer is: it comes from elsewhere each time, as what is under one at rest shows no hint. */
let place = 0;

/** The hint a pointer resting on the element shows (a kit Tooltip), read once it opens; a hint kept
 * hidden (a sidebar row's, while its name is in sight) is none. */
export async function hint(el: Element): Promise<string | null> {
  const content = () => document.querySelector('[data-slot="tooltip-content"]:not([hidden])');
  const clientX = ++place;
  await act(async () => {
    for (const type of ["pointerenter", "pointerover", "pointermove"])
      el.dispatchEvent(
        new PointerEvent(type, { bubbles: type !== "pointerenter", pointerType: "mouse", clientX }),
      );
    for (const type of ["mouseenter", "mouseover", "mousemove"])
      el.dispatchEvent(new MouseEvent(type, { bubbles: type !== "mouseenter" }));
  });
  for (let i = 0; i < 100 && content() === null; i++)
    await run(() => new Promise((resolve) => setTimeout(resolve, 10)));
  const text = content()?.textContent ?? null;
  await act(async () => {
    for (const type of ["pointerleave", "mouseleave"])
      el.dispatchEvent(new PointerEvent(type, { pointerType: "mouse" }));
  });
  await settle();
  return text;
}

/** Gives every FloatingBall's area a size (800×600), so its ball is drawn. */
export function sizeFloatingBalls(): void {
  for (const edge of ["clientWidth", "clientHeight"] as const) {
    const own = Object.getOwnPropertyDescriptor(Element.prototype, edge)!;
    Object.defineProperty(HTMLElement.prototype, edge, {
      configurable: true,
      get(this: HTMLElement) {
        if (this.dataset["slot"] === "floating-ball") return edge === "clientWidth" ? 800 : 600;
        return own.get!.call(this);
      },
    });
  }
}
