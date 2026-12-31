/**
 * One registry for every form: the kit's forms join the one that older plugins' forms are in, so a
 * dialog that holds both kinds asks once and finds both. What asks (lib/unsaved/unsaved-prompt.tsx,
 * navigation-guard.tsx) imports this before anything mounts. When this folder goes, the kit's own
 * `UnsavedChangesPrompt` takes the place of `UnsavedPrompt`.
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

export { useUnsavedPrompt } from "@prismshadow/penguin-ui";
