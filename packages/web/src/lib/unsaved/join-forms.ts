/**
 * One registry for every form: the kit's forms join the one the older forms are in, so a dialog that
 * holds both kinds asks once and finds both. The two modules that ask (unsaved-prompt.tsx,
 * navigation-guard.tsx) import this before anything mounts.
 *
 * It goes with the last form that takes `useFormDraft` from the old library. The kit's own
 * `UnsavedChangesPrompt` then takes the place of `UnsavedPrompt`.
 */
import { joinUnsavedRegistry } from "@prismshadow/penguin-kit";
import {
  clearSaving,
  clearUnsaved,
  confirmDiscard,
  discardUnsaved,
  hasUnsaved,
  isSaving,
  markSaving,
  markUnsaved,
} from "@prismshadow/penguin-ui";

joinUnsavedRegistry({
  markUnsaved,
  clearUnsaved,
  hasUnsaved,
  discardUnsaved,
  markSaving,
  clearSaving,
  isSaving,
  confirmDiscard,
});
