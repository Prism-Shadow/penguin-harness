/**
 * Escape leaves Settings for the address it was opened from (settings-route.tsx), from wherever
 * the focus is on the page or in its sidebar. Only three things keep the key: an open popup or
 * layer (a dialog, a list, a menu), a text field with text in it, and an input method composing.
 *
 * What is open is read as the key goes down, in the window's capture phase: a list or a menu
 * closes on the same press, and by the time the press comes back up nothing would be open. The
 * leave itself waits for the page's own handlers (a shortcut being recorded, a search field that
 * clears), which answer the key with `preventDefault`. It listens on the root element, one step
 * before the document, where an open tooltip closes on the key and stops it: a tooltip is not a
 * layer, and the press that hides one still leaves.
 */
import { useEffect, useRef } from "react";
import { hasEscLayers } from "@prismshadow/penguin-ui";
import { kitLayerOpen } from "@prismshadow/penguin-web/internal";
import { useLeaveSettings } from "./settings-sidebar";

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

/** Whether the press is in a text field that holds text, which Escape must not leave behind. */
function inFilledField(target: EventTarget | null): boolean {
  if (target instanceof HTMLTextAreaElement) return target.value !== "";
  if (target instanceof HTMLInputElement) return !NOT_TEXT.has(target.type) && target.value !== "";
  return (
    target instanceof HTMLElement &&
    target.isContentEditable &&
    (target.textContent ?? "").trim() !== ""
  );
}

export function useEscapeLeaves(): void {
  const leave = useLeaveSettings();
  const latest = useRef(leave);
  latest.current = leave;
  useEffect(() => {
    let held = false;
    const down = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      held = event.isComposing || hasEscLayers() || kitLayerOpen() || inFilledField(event.target);
    };
    const answer = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || held || event.defaultPrevented) return;
      event.preventDefault();
      latest.current();
    };
    const root = document.documentElement;
    window.addEventListener("keydown", down, true);
    root.addEventListener("keydown", answer);
    return () => {
      window.removeEventListener("keydown", down, true);
      root.removeEventListener("keydown", answer);
    };
  }, []);
}
