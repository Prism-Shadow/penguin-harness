/**
 * Type to search, as a launcher does: while the App Center holds the focus (a tile or button
 * inside it, or nothing focused when the App Center is the whole page) and no text field has it,
 * a printable key moves the caret into the search box and starts the search with that character.
 * The box itself stays unfocused until then, so the page opens without a focus ring on it.
 *
 * Left alone: a key with Ctrl, Alt or Meta (the app's and the browser's shortcuts), Space (it
 * presses the focused tile), a key an earlier handler already took, a key typed into any text
 * field, select or editable region, a key whose focus sits outside the App Center (a dialog, a
 * menu, an app's window), any key while a window or menu is open over the page, and an IME composition, whose first key is not the character it ends
 * with — Chinese input starts in the box itself.
 */
import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import { kitLayerOpen } from "@prismshadow/penguin-web/internal";

/** Whether `element` takes typed text itself. */
function takesText(element: Element): boolean {
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) return true;
  if (element instanceof HTMLSelectElement) return true;
  return element instanceof HTMLElement && element.isContentEditable;
}

/** The character `event` would type into a search, or null for any other key. */
function typedCharacter(event: KeyboardEvent): string | null {
  if (event.defaultPrevented || event.isComposing) return null;
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  // `key` is the character itself for a printable key and a name ("Enter", "Process") otherwise.
  if ([...event.key].length !== 1 || event.key === " ") return null;
  return event.key;
}

/**
 * Listens while `enabled`: a printable key typed with the focus inside `root` (or on the page's
 * body, when `ownsPage`), and no text field focused, goes to `onType` (which appends it to the
 * query) and the caret to `box`. Beside a docked conversation the App Center does not own the
 * page, so a key typed with nothing focused stays the page's.
 */
export function useTypeToSearch(
  root: RefObject<HTMLElement | null>,
  box: RefObject<HTMLInputElement | null>,
  onType: (character: string) => void,
  { enabled, ownsPage }: { enabled: boolean; ownsPage: boolean },
): void {
  // The latest callback, read when a key arrives, so the listener is added once per enabling.
  const typed = useRef(onType);
  typed.current = onType;
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const character = typedCharacter(event);
      if (character === null) return;
      const focused = document.activeElement;
      if (focused === null || focused === document.body) {
        if (!ownsPage || kitLayerOpen()) return;
      } else if (!root.current?.contains(focused) || takesText(focused)) return;
      const input = box.current;
      if (input === null) return;
      event.preventDefault();
      typed.current(character);
      input.focus({ preventScroll: true });
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [enabled, ownsPage, root, box]);
}
