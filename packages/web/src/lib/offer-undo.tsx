/**
 * One short line for something that was put away with one press and can come back as easily
 * (archiving a chat, hiding an app, a changed compaction threshold): what happened, and Undo.
 *
 * One line at a time: a newer one takes the place of the one before it, which comes back once the
 * newer is undone, so what was done in a row is undone in a row. A line that closes by itself, or
 * is closed, ends them all.
 *
 * The `notice.undo` shortcut (Cmd+Z, Ctrl+Z) does it too while the line is up, except behind a dialog or a
 * menu, in a terminal and in a text field with text in it or emptied since the line came: those
 * have a use of their own for it. An empty field nobody wrote in has none, and the message box of
 * the new chat that takes an archived one's place holds the focus. A failed undo says so; one that
 * worked shows in the thing coming back.
 */
import { toast } from "@prismshadow/penguin-kit";
import { hasEscLayers } from "@prismshadow/penguin-ui";

import { CommandKbd } from "../components/ui/chord-kbd";
import { kitLayerOverPage } from "./kit-layers";
import { inEditable } from "./selection-copy";
import { onCommand } from "./shortcuts/dispatcher";
import { S } from "./strings";
import { toastApiError } from "./toast-api-error";

const ID = "offer-undo";
/** Longer than a plain notice: the reader finds out here that the press was the wrong one. */
const STAYS_MS = 10_000;

/** Whether the key means something where the focus is. `edited`: the field last written in since. */
function keyTaken(edited: EventTarget | null): boolean {
  if (hasEscLayers() || kitLayerOverPage()) return true;
  const at = document.activeElement;
  if (at === null || !inEditable(at)) return false;
  if (at.closest(".xterm") !== null || at === edited) return true;
  return ("value" in at ? at.value : at.textContent) !== "";
}

interface Offer {
  /** What happened. */
  text: string;
  undo: () => void | Promise<unknown>;
}
/** What can be undone, the newest last: its line is the one shown. */
let offers: readonly Offer[] = [];
/** Withdraws them all; null while there is none. */
let withdraw: (() => void) | null = null;

/**
 * Returns what withdraws the offer, for something that did not happen after all. The offer stands at
 * once, for the shortcut and before any older one; `after` ms later its line is drawn, or with the
 * next press or key, so the line of an older offer still up is never pressed in its place.
 */
export function offerUndo(
  text: string,
  undo: () => void | Promise<unknown>,
  { after = 0 }: { after?: number } = {},
): () => void {
  const offer = { text, undo };
  show([...offers, offer], after);
  return () => {
    if (offers.includes(offer)) show(offers.filter((other) => other !== offer));
  };
}

/** Puts up the line of the newest of `next`, or takes the line away with the last one. */
function show(next: readonly Offer[], after = 0): void {
  withdraw?.();
  const newest = next.at(-1);
  if (newest === undefined) {
    toast.close(ID);
    return;
  }
  offers = next;
  const { text, undo } = newest;
  const run = () => {
    if (withdraw !== over) return;
    show(next.slice(0, -1));
    void (async () => undo())().catch((e: unknown) => toastApiError(e));
  };
  let edited: EventTarget | null = null;
  const note = (event: Event) => {
    edited = event.target;
  };
  document.addEventListener("input", note, true);
  const stop = onCommand("notice.undo", () => {
    if (keyTaken(edited)) return false;
    run();
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const drawn = () => {
    clearTimeout(timer);
    for (const type of ["pointerdown", "keydown"]) window.removeEventListener(type, draw, true);
  };
  const over = () => {
    if (withdraw !== over) return;
    withdraw = null;
    offers = [];
    drawn();
    stop();
    document.removeEventListener("input", note, true);
  };
  const draw = () => {
    drawn();
    toast.add({
      id: ID,
      title: text,
      timeout: STAYS_MS,
      actionProps: {
        children: (
          <>
            {S.common.undo}
            <CommandKbd id="notice.undo" className="max-md:hidden" />
          </>
        ),
        onClick: run,
        // A click takes the focus from nobody: it stays in the message box, or on the card.
        onMouseDown: (event) => event.preventDefault(),
      },
      onClose: over,
    });
  };
  withdraw = over;
  if (after <= 0) return draw();
  timer = setTimeout(draw, after);
  for (const type of ["pointerdown", "keydown"]) window.addEventListener(type, draw, true);
}
