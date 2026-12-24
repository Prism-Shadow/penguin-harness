/**
 * The two shapes of form an Agent's page has: a card with its own Save and Reset row, and a dialog
 * that writes on its button and asks before typed words are thrown away.
 */
import { useRef, useState, type ReactNode } from "react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Spinner,
} from "@prismshadow/penguin-kit";
import { useFormDraft, useGuardedClose } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";
import { SettingsFormFooter } from "@prismshadow/penguin-library-setting/web/settings-kit";

export interface CardForm<T> {
  form: ReturnType<typeof useFormDraft<T>>;
  busy: boolean;
  /**
   * Writes the draft; what was stored becomes what it is compared with. A refusal keeps it, and so
   * does the answer with what was typed while it was on its way: that stays, unsaved.
   */
  submit: () => Promise<void>;
}

/** A card's draft over what is stored. `write` resolves with what is stored now, null on a refusal. */
export function useCardForm<T>(
  stored: T,
  write: (draft: T, baseline: T) => Promise<T | null>,
  normalize?: (draft: T) => unknown,
): CardForm<T> {
  // While a save runs the form goes on comparing with what was stored at the press. The page renews
  // `stored` before the save has ended: the old text typed back would then pass for no edit at all,
  // and the text that was sent would take its place.
  const [atPress, setAtPress] = useState<{ stored: T } | null>(null);
  const form = useFormDraft(
    atPress === null ? stored : atPress.stored,
    normalize === undefined ? {} : { normalize },
  );
  const latest = useRef(form.draft);
  latest.current = form.draft;
  const submit = async () => {
    const sent = form.draft;
    setAtPress({ stored });
    try {
      const now = await write(sent, form.baseline);
      if (now === null) return;
      const typed = latest.current;
      form.adopt(now);
      if (typed !== sent) form.setDraft(typed);
    } finally {
      setAtPress(null);
    }
  };
  return { form, busy: atPress !== null, submit };
}

/** The card's Save and Reset, there while something is unsaved. */
export function CardFormFooter<T>({
  at,
  onSave = () => void at.submit(),
  onReset = at.form.reset,
}: {
  at: CardForm<T>;
  onSave?: () => void;
  onReset?: () => void;
}) {
  return (
    <SettingsFormFooter
      dirty={at.form.dirty}
      busy={at.busy}
      onReset={onReset}
      onSave={onSave}
      saveLabel={S.common.save}
      resetLabel={S.common.reset}
    />
  );
}

/** A dialog's draft: `requestClose` is every way out of it, `run` the write its button starts. */
export function useDialogForm<T>(
  initial: T,
  onClose: () => void,
  normalize?: (draft: T) => unknown,
) {
  const form = useFormDraft(initial, normalize === undefined ? {} : { normalize });
  const [busy, setBusy] = useState(false);
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });
  /** Closes the dialog once `work` says it is stored. */
  const run = async (work: () => Promise<boolean>) => {
    setBusy(true);
    try {
      if (await work()) onClose();
    } finally {
      setBusy(false);
    }
  };
  return { form, busy, requestClose, run };
}

/** The dialog around such a form: its fields, Cancel and the one button that writes. */
export function FormDialog({
  at,
  title,
  submitLabel,
  submitDisabled = false,
  onSubmit,
  children,
  open,
  onOpenChangeComplete,
}: {
  at: { busy: boolean; requestClose: () => void };
  title: ReactNode;
  submitLabel: string;
  submitDisabled?: boolean;
  onSubmit: () => void;
  children: ReactNode;
  open: boolean;
  onOpenChangeComplete?: (open: boolean) => void;
}) {
  return (
    <Dialog
      open={open}
      {...(onOpenChangeComplete !== undefined ? { onOpenChangeComplete } : {})}
      onOpenChange={(next) => {
        if (!next) at.requestClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {children}
        <DialogFooter>
          <Button variant="outline" onClick={at.requestClose}>
            {S.common.cancel}
          </Button>
          <Button disabled={at.busy || submitDisabled} onClick={onSubmit}>
            {at.busy && <Spinner />}
            {submitLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
