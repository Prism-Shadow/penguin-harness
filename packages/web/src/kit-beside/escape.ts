/**
 * One Escape closes one layer, whichever library drew it. penguin-ui keeps a stack of its open
 * layers; Base UI, under the kit, closes its own. So each open kit layer takes a place on that stack:
 * shortcuts rest behind it like behind any other, and a press goes to penguin-ui alone while the
 * layer on top is penguin-ui's.
 */
import {
  hasEscLayers as hasOlderLayers,
  isTopEscLayer,
  popEscLayer,
  pushEscLayer,
} from "@prismshadow/penguin-ui";

/** What waits with a page that was left (page-slot.tsx) is open for its return, and no layer now. */
const WAITS = ':not([data-overlays]:not([data-overlays="here"]) *)';
const OPEN_KIT_LAYER = [
  `[data-slot][data-open]:is([role="dialog"], [role="alertdialog"], [role="menu"])${WAITS}`,
  `[data-slot="select-content"][data-open]${WAITS}`,
].join(", ");

/** The kit's places on the stack, in the order its layers opened. */
const places: symbol[] = [];

/** Whether one of penguin-ui's layers is on top; a kit dialog asks before it takes an Escape. */
export function hasEscLayers(): boolean {
  const kits = places.at(-1);
  return kits === undefined ? hasOlderLayers() : !isTopEscLayer(kits);
}

export function joinEscapeLayers(): void {
  let passingOn = false;
  const sync = () => {
    const open = document.querySelectorAll(OPEN_KIT_LAYER).length;
    while (places.length < open) places.push(pushEscLayer());
    while (places.length > open) popEscLayer(places.pop()!);
  };
  // Two observers: one that watches the same element twice keeps only the second watch.
  new MutationObserver(sync).observe(document.body, { childList: true });
  const marks = { subtree: true, attributeFilter: ["data-open", "data-overlays"] };
  new MutationObserver(sync).observe(document.body, marks);
  // A popup inside a kit dialog mounts deeper than the observer looks: it is counted by the press
  // that opens the next layer.
  window.addEventListener("pointerdown", sync, true);
  window.addEventListener(
    "keydown",
    (event) => {
      if (passingOn) return;
      sync();
      if (event.key !== "Escape" || event.isComposing) return;
      if (places.length === 0 || !hasEscLayers()) return;
      event.stopImmediatePropagation();
      // Once more, for penguin-ui alone: the field it was made in may keep it (a search is cleared first),
      // else it goes on to the window, where penguin-ui listens. Base UI leaves a press with this key
      // code to an input method.
      const press = { key: "Escape", keyCode: 229, bubbles: true, cancelable: true };
      passingOn = true;
      (event.target ?? window).dispatchEvent(new KeyboardEvent("keydown", press));
      passingOn = false;
    },
    true,
  );
}
