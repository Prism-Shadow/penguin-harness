import { useLayoutEffect } from "react";
import { flushSync } from "react-dom";
import { holdsKey } from "@prismshadow/penguin-library-session/web/chat/type-ahead";
import { addressIsAhead, askForPages, goAhead, pagesAsked } from "./page-asked";
import type { PageLayout } from "./page-layout";
import { commandKeyHeld } from "./shortcuts/mod-held";

/** Keys that do nothing by themselves. */
const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock", "Fn"]);
/** Where a key is the element's own, whatever page is on screen. */
const TAKES_KEYS =
  "input, textarea, select, iframe, [contenteditable], [role=dialog], [role=alertdialog], [role=menu], [role=listbox]";

/**
 * A key pressed while a conversation is being prepared is meant for that one: it is brought at
 * once, and then the key does what it does there. A key held down steps on through the
 * conversations, and waits for none of them; neither does a letter, which the box that stands in
 * for the conversation's takes (type-ahead.ts). Before that, while not even the address is
 * rendered, a key that no element takes for itself would act on the page that was left: it does
 * nothing.
 */
export function useKeysWhileAhead(bring: (layout: PageLayout) => void): void {
  useLayoutEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const { key, repeat } = event;
      if (MODIFIERS.has(key)) return;
      if (addressIsAhead()) {
        const holder = document.activeElement;
        if (commandKeyHeld(event) || holder?.closest(TAKES_KEYS)) return;
        // A focused button or row keeps what moves on from it and what presses it.
        const free = holder === null || holder === document.body;
        if (!free && key !== "Escape" && (key.length > 1 || key === " ")) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      const next = pagesAsked();
      if (next === null || repeat || holdsKey(event)) return;
      flushSync(() => bring(next));
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      askForPages(null);
      goAhead(null);
    };
  }, []);
}
