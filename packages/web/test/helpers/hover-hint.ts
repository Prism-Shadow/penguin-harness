/**
 * What a reader is shown on resting the pointer on an element: the app's own `TooltipLayer` is
 * mounted beside the page for one hover, the pointer's `pointerover` reaches the element, and once
 * the open delay has passed the panel that opened (if any) is read, from the layer or from a
 * `<Tooltip>` wrapper around the element. jsdom lays nothing out, so no text reads as cut off: a
 * hint over visible text opens only when its caller marked it as adding to that text.
 */
import { act, createElement as h } from "react";
import { HOVER_OPEN_DELAY_MS, TooltipLayer } from "@prismshadow/penguin-ui";
import { mount } from "./dom";

/** The hover hint's words, or null when resting the pointer on `el` opens none. */
export async function hoverHint(el: Element): Promise<string | null> {
  const layer = await mount(h(TooltipLayer));
  try {
    await act(async () => {
      el.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, HOVER_OPEN_DELAY_MS + 50));
    });
    return document.querySelector('[data-testid="tooltip"]')?.textContent ?? null;
  } finally {
    await act(async () => {
      el.dispatchEvent(new MouseEvent("pointerout", { bubbles: true }));
    });
    await layer.unmount();
  }
}
