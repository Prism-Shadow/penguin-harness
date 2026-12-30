/**
 * A create dialog's form, which starts from what was typed last time when that was refused after the
 * dialog had been closed (`useCreateRun` keeps it). It counts as unsaved, so Cancel asks as before.
 */
import { useLayoutEffect, useState } from "react";
import { InfoIcon } from "lucide-react";
import {
  Alert,
  AlertDescription,
  useFormDraft,
  type FormDraft,
  type FormDraftOptions,
} from "@prismshadow/penguin-kit";
import { dropKeptDraft, keptDraft } from "../../lib/kept-drafts";
import { S } from "../../lib/strings";

export interface CreateDraft<T> extends FormDraft<T> {
  /** Which dialog this is, and where it creates: a refused draft waits under it. */
  place: string;
  /** What was typed last time is back in the fields. */
  restored: boolean;
}

export function useCreateDraft<T extends object>(
  place: string,
  empty: T,
  {
    restore = (before) => before,
    ...options
  }: FormDraftOptions<T> & {
    /** What of the draft before still holds in this opening. */
    restore?: (before: T) => T;
  } = {},
): CreateDraft<T> {
  const form = useFormDraft(empty, options);
  const [before] = useState(() => {
    const draft = keptDraft<T>(place);
    return draft === undefined ? undefined : restore(draft);
  });
  const { setDraft } = form;
  useLayoutEffect(() => {
    if (before === undefined) return;
    dropKeptDraft(place);
    setDraft(before);
    // Once for an opening: the place is the dialog's own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return { ...form, place, restored: before !== undefined };
}

/** Says above the fields that what they hold was typed before. */
export function RestoredDraft({ restored }: { restored: boolean }) {
  if (!restored) return null;
  return (
    <Alert>
      <InfoIcon />
      <AlertDescription>{S.semanticId.draftRestored}</AlertDescription>
    </Alert>
  );
}
