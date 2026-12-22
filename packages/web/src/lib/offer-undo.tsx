/**
 * One short line for something that was put away with one press and can come back as easily
 * (archiving a chat, hiding an app): what happened, and Undo.
 *
 * One line at a time: a newer one takes the place of the one before it, whose undo is then over.
 * The `undo` shortcut (Cmd+Z, Ctrl+Z) does it too while the line is up, except behind a dialog or a
 * menu, in a terminal and in a text field with text in it: those have a use of their own for it. An empty field has none, and
 * the message box of the new chat that takes an archived one's place holds the focus. A failed undo
 * says so; one that worked shows in the thing coming back.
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
const STAYS_MS = 8000;

/** Whether the key means something where the focus is. */
function keyTaken(): boolean {
  if (hasEscLayers() || kitLayerOverPage()) return true;
  const at = document.activeElement;
  if (at === null || !inEditable(at)) return false;
  return at.closest(".xterm") !== null || ("value" in at ? at.value : at.textContent) !== "";
}

/** Withdraws the undo on offer; null while there is none. */
let withdraw: (() => void) | null = null;

export function offerUndo(text: string, undo: () => void | Promise<unknown>): void {
  withdraw?.();
  const run = () => {
    if (withdraw !== over) return;
    over();
    toast.close(ID);
    void (async () => undo())().catch((e: unknown) => toastApiError(e));
  };
  const stop = onCommand("undo", () => {
    if (keyTaken()) return false;
    run();
  });
  const over = () => {
    if (withdraw !== over) return;
    withdraw = null;
    stop();
  };
  withdraw = over;
  toast.add({
    id: ID,
    title: text,
    timeout: STAYS_MS,
    actionProps: {
      children: (
        <>
          {S.common.undo}
          <CommandKbd id="undo" className="max-md:hidden" />
        </>
      ),
      onClick: run,
    },
    onClose: over,
  });
}
