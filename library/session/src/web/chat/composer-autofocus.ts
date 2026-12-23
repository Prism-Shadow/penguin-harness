/**
 * The composer takes the keyboard each time it comes on screen: entering a Session from the
 * home composer, opening one from the sidebar, switching back to one the page workspace kept
 * alive, and opening the draft. The caret stays where the text has it: where it was left, or at the
 * end of a draft the composer mounted with (chat-input.tsx places it).
 *
 * Not React's `autoFocus`. That runs once, in the commit that mounts the textarea, and a
 * conversation's composer mounts inside an `<Activity>` that stays hidden until its history
 * has loaded (main-chat-body.tsx keeps it mounted so a resumed pane keeps its draft); a page
 * the workspace keeps alive is hidden the same way (page-slot.tsx). A hidden mount does not
 * focus, and revealing the subtree does not replay `autoFocus`, so every opened Session's
 * composer sat without focus and typing went nowhere. An Activity does replay its effects on
 * every reveal, and that reveal is the moment wanted here. A page brought back while its leave
 * fade still runs never hid, so nothing is revealed: its return to the front is counted
 * (`usePageArrival`) and counts as coming on screen too.
 *
 * It never takes the keyboard from someone using it, and does nothing on a touch-first device
 * (composer-focus-rule.ts).
 */
import { useEffect, useRef, type RefObject } from "react";
import { hasEscLayers } from "@prismshadow/penguin-ui";
import {
  COARSE_POINTER_QUERY,
  afterPalette,
  kitLayerOpen,
  usePageArrival,
  usePaneFocus,
} from "@prismshadow/penguin-web/internal";
import { composerMayTakeFocus, focusHolder, type FocusMoment } from "./composer-focus-rule";

/**
 * Focuses `ref`'s text box, caret and selection as they are, whenever the calling component comes on
 * screen (its mount, each reveal of an `<Activity>` around it, and each return of its page to the
 * front), if {@link composerMayTakeFocus} allows it at that moment. Off when `enabled` is false.
 */
export function useComposerAutoFocus(
  ref: RefObject<HTMLTextAreaElement | null>,
  enabled: boolean,
): void {
  const paneFocused = usePaneFocus();
  // Read when the composer comes on screen, not a reason to refocus it: a click that brings a
  // pane beside to the front is the user choosing where to click, not an arrival.
  const paneRef = useRef(paneFocused);
  paneRef.current = paneFocused;
  const arrival = usePageArrival();
  useEffect(() => {
    if (!enabled) return;
    const take = () => {
      const el = ref.current;
      if (!el || !el.isConnected || el.disabled || document.activeElement === el) return;
      const moment: FocusMoment = {
        coarsePointer: window.matchMedia?.(COARSE_POINTER_QUERY).matches === true,
        layerOpen: hasEscLayers() || kitLayerOpen(),
        paneFocused: paneRef.current,
        holder: focusHolder(document.activeElement, document),
      };
      if (!composerMayTakeFocus(moment)) return;
      el.focus({ preventScroll: true });
    };
    // One frame later: the route's own effects (a dialog opened on arrival) have run, and a
    // page hidden in the same commit has given up its focus. The search palette that opened this
    // page may still be fading then, with the caret in its field: the composer waits for it.
    let cancelWait = () => {};
    const frame = requestAnimationFrame(() => {
      cancelWait = afterPalette(take);
    });
    return () => {
      cancelAnimationFrame(frame);
      cancelWait();
    };
    // `arrival` is no value read here: it reruns the effect when the page comes back to the front.
  }, [ref, enabled, arrival]);
}

/**
 * Puts the keyboard back in `box` once its message has gone. The send can take a while, and by
 * then the person may type elsewhere: in a dialog, another field, or the stand-in that holds the
 * next message for the conversation this one began (type-ahead.ts).
 */
export function focusAfterSend(box: HTMLTextAreaElement | null): void {
  if (hasEscLayers() || kitLayerOpen()) return;
  if (focusHolder(document.activeElement, document) !== "typing") box?.focus();
}
