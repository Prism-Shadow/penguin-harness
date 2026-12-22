/**
 * One short line for something that was put away with one press and can come back as easily
 * (archiving a chat, hiding an app): what happened, and Undo.
 *
 * One line at a time: a newer one takes the place of the one before it, whose undo is then over.
 * Cmd+Z (Ctrl+Z) undoes too while the line is up, except in a text field or a terminal, which have
 * an undo of their own. A failed undo says so; one that worked shows in the thing coming back.
 */
import { toast } from "@prismshadow/penguin-kit";

import { inEditable } from "./selection-copy";
import { S } from "./strings";
import { toastApiError } from "./toast-api-error";

const ID = "offer-undo";
/** Longer than a plain notice: the reader finds out here that the press was the wrong one. */
const STAYS_MS = 8000;

/** What the line on screen undoes; null while there is none. */
let offered: (() => void) | null = null;

function onKeyDown(e: KeyboardEvent) {
  if (e.defaultPrevented || e.key.toLowerCase() !== "z") return;
  if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
  if (e.target instanceof Node && inEditable(e.target)) return;
  e.preventDefault();
  offered?.();
}

function offer(next: (() => void) | null) {
  offered = next;
  document.removeEventListener("keydown", onKeyDown);
  if (next !== null) document.addEventListener("keydown", onKeyDown);
}

export function offerUndo(text: string, undo: () => void | Promise<unknown>): void {
  const run = () => {
    if (offered !== run) return;
    offer(null);
    toast.close(ID);
    void (async () => undo())().catch((e: unknown) => toastApiError(e));
  };
  offer(run);
  toast.add({
    id: ID,
    title: text,
    timeout: STAYS_MS,
    actionProps: { children: S.common.undo, onClick: run },
    onClose: () => {
      if (offered === run) offer(null);
    },
  });
}
