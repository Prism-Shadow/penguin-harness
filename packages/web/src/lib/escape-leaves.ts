/**
 * Escape leaves what took the page over: Settings, for the address it was opened from
 * (settings-route.tsx), an app's full screen (page-area.tsx) and a panel's (dock-panel.tsx), from wherever the focus is on
 * the page. Only three things keep the key: an open popup or layer (a dialog, a list, a menu), a
 * text field with text in it, and an input method composing. The field keeps it once: it gives up
 * the focus, its text as it was, so the next press leaves. A link to a setting puts the focus in a
 * filled field by itself, and Escape is never dead there.
 *
 * What is open is read as the key goes down, in the window's capture phase: a list or a menu
 * closes on the same press, and by the time the press comes back up nothing would be open. The
 * leave itself waits for the page's own handlers (a shortcut being recorded, a search field that
 * clears), which answer the key with `preventDefault`. It listens on the root element, one step
 * before the document, where an open tooltip closes on the key and stops it: a tooltip is not a
 * layer, and the press that hides one still leaves.
 *
 * A terminal and an app keep every Escape: the terminal stops the key, and an app's is raised again
 * on the window, not on the page, as nobody here can tell whether the app used it.
 */
import { useEffect, useRef } from "react";
import { hasEscLayers } from "@prismshadow/penguin-ui";
import { kitLayerOpen } from "./kit-layers";

/** Who leaves on Escape, in the order they came: the last one has the key, and the next press is
 * the one's before it. */
const waiting: object[] = [];

/** Inputs that hold no text of the reader's: a checkbox's value is "on", a slider's a number. */
const NOT_TEXT = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

/** Whether the press is in a text field that holds text, which it must not leave from. */
function inFilledField(target: EventTarget | null): boolean {
  if (target instanceof HTMLTextAreaElement) return target.value !== "";
  if (target instanceof HTMLInputElement) return !NOT_TEXT.has(target.type) && target.value !== "";
  return (
    target instanceof HTMLElement &&
    target.isContentEditable &&
    (target.textContent ?? "").trim() !== ""
  );
}

/** Calls `leave` on Escape, under the rules above, while `active`. */
export function useEscapeLeaves(leave: () => void, active = true): void {
  const latest = useRef(leave);
  latest.current = leave;
  useEffect(() => {
    if (!active) return;
    const me = {};
    waiting.push(me);
    let held = false;
    let filled = false;
    const down = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      held = event.isComposing || hasEscLayers() || kitLayerOpen();
      filled = inFilledField(event.target);
    };
    const answer = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || held || event.defaultPrevented) return;
      if (waiting.at(-1) !== me) return;
      event.preventDefault();
      if (filled) (event.target as HTMLElement).blur();
      else latest.current();
    };
    const root = document.documentElement;
    window.addEventListener("keydown", down, true);
    root.addEventListener("keydown", answer);
    return () => {
      waiting.splice(waiting.indexOf(me), 1);
      window.removeEventListener("keydown", down, true);
      root.removeEventListener("keydown", answer);
    };
  }, [active]);
}
