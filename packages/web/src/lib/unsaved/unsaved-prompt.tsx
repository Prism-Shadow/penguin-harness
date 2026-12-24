/**
 * The one prompt every way of leaving a form with unsaved edits shows, and the unload guard
 * while one is dirty: the kit's `AlertDialog` (the same confirmation every other destructive
 * choice in the app gets), a title that asks, a line that says what is lost, 「继续编辑」 and the
 * destructive 「放弃修改」. The asking and answering stay the UI package's (`useUnsavedPrompt`:
 * `confirmDiscard`, `guardLeave`, `useGuardedClose` and the route guard all ask through it).
 *
 * Escape, like the cancel button, answers "keep editing", and the dialog that asked stays open
 * behind the prompt. The prompt is mounted at the app's root, not inside that dialog, so the two
 * are siblings to the kit and each would act on one Escape; in whichever order they ran, the
 * dialog's close could ask again the moment the prompt had answered. While the question is up
 * the prompt therefore takes Escape first (capture, on the window) and nothing else hears it.
 *
 * A component of its own so the dictionary is read during its own render — `S` is swapped on a
 * language switch, and props built in a parent that does not re-render would keep the old words.
 */
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@prismshadow/penguin-kit";
import { useEffect } from "react";
import { useUnsavedPrompt } from "@prismshadow/penguin-ui";
import { S } from "../strings";
import "./join-forms";

export function UnsavedPrompt() {
  const { asking, answer } = useUnsavedPrompt();
  useEffect(() => {
    if (!asking) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      answer(false);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [asking, answer]);
  return (
    <AlertDialog
      open={asking}
      onOpenChange={(open) => {
        if (!open) answer(false);
      }}
    >
      <AlertDialogContent data-unsaved-prompt>
        <AlertDialogHeader>
          <AlertDialogTitle>{S.common.discardTitle}</AlertDialogTitle>
          <AlertDialogDescription>{S.common.discardBody}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{S.common.keepEditing}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => answer(true)}>
            {S.common.discard}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
