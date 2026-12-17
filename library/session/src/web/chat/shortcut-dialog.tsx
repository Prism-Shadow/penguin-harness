import { useId, useRef, useState } from "react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  Textarea,
} from "@prismshadow/penguin-kit";
import { useFormDraft, useGuardedClose } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";
import { SHORTCUT_PROMPT_MAX, SHORTCUT_TITLE_MAX, type ShortcutDraft } from "./user-shortcuts";

/**
 * The create / edit dialog. It opens on the shortcut being edited, or on a new one already
 * filled from the composer — that prefill is where it starts, so closing it untouched asks
 * nothing, and a valid new shortcut can be saved as it stands. Save waits for its write: a
 * refused one leaves the dialog open with what was typed.
 *
 * The kit's Forms pattern: Save stays pressable (except while it writes, or on an edit that
 * changed nothing), the fields are checked when it is pressed, each error sits under its field
 * and the caret goes to the first; after that, a field is rechecked as it changes.
 */
export function ShortcutDialog({
  open = true,
  opening,
  onClose,
  onClosed,
  onSave,
}: {
  /** False once it is closing: it stays mounted until `onClosed`, so its exit can run. */
  open?: boolean;
  opening: ShortcutDraft;
  onClose: () => void;
  /** The close animation ended: the host can unmount it. */
  onClosed?: () => void;
  onSave: (draft: ShortcutDraft) => Promise<boolean>;
}) {
  const form = useFormDraft(opening, {
    normalize: (d) => ({ id: d.id, title: d.title.trim(), prompt: d.prompt.trim() }),
  });
  const draft = form.draft;
  const [busy, setBusy] = useState(false);
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });
  const editing = draft.id !== null;
  /** Set by the first Save: from then on each field says what is wrong with it. */
  const [submitted, setSubmitted] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const check = () => {
    const title = draft.title.trim();
    const prompt = draft.prompt.trim();
    return {
      title:
        title === ""
          ? S.chat.shortcuts.titleRequired
          : title.length > SHORTCUT_TITLE_MAX
            ? S.chat.shortcuts.titleTooLong(SHORTCUT_TITLE_MAX)
            : null,
      prompt:
        prompt === ""
          ? S.chat.shortcuts.promptRequired
          : prompt.length > SHORTCUT_PROMPT_MAX
            ? S.chat.shortcuts.promptTooLong(SHORTCUT_PROMPT_MAX)
            : null,
    };
  };
  const errors = submitted ? check() : { title: null, prompt: null };
  // A new shortcut is a change on its own; an edit has to change something.
  const unchanged = editing && !form.dirty;

  const save = async () => {
    if (busy || unchanged) return;
    setSubmitted(true);
    const found = check();
    if (found.title !== null) return titleRef.current?.focus();
    if (found.prompt !== null) return promptRef.current?.focus();
    setBusy(true);
    // On success the host closes the dialog; a refused write leaves the typing as it was.
    if (!(await onSave(draft))) setBusy(false);
  };

  const titleId = useId();
  const promptId = useId();
  const titleError = errors.title;
  const promptError = errors.prompt;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) requestClose();
      }}
      onOpenChangeComplete={(next) => {
        if (!next) onClosed?.();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {editing ? S.chat.shortcuts.editTitle : S.chat.shortcuts.createTitle}
          </DialogTitle>
        </DialogHeader>
        <FieldGroup>
          <Field data-invalid={titleError !== null || undefined}>
            <FieldLabel htmlFor={titleId}>{S.chat.shortcuts.titleLabel}</FieldLabel>
            <Input
              id={titleId}
              ref={titleRef}
              required
              value={draft.title}
              autoFocus
              maxLength={SHORTCUT_TITLE_MAX}
              aria-invalid={titleError !== null || undefined}
              onChange={(e) => form.patch({ title: e.target.value })}
            />
            {titleError !== null ? (
              <FieldError>{titleError}</FieldError>
            ) : (
              <FieldDescription>{S.chat.shortcuts.titleHint(SHORTCUT_TITLE_MAX)}</FieldDescription>
            )}
          </Field>
          <Field data-invalid={promptError !== null || undefined}>
            <FieldLabel
              htmlFor={promptId}
              info={S.chat.shortcuts.promptInfo}
              infoSubject={S.chat.shortcuts.promptLabel}
            >
              {S.chat.shortcuts.promptLabel}
            </FieldLabel>
            <Textarea
              id={promptId}
              ref={promptRef}
              required
              value={draft.prompt}
              rows={8}
              maxLength={SHORTCUT_PROMPT_MAX}
              aria-invalid={promptError !== null || undefined}
              onChange={(e) => form.patch({ prompt: e.target.value })}
              className="max-h-[50vh]"
            />
            {promptError !== null ? (
              <FieldError>{promptError}</FieldError>
            ) : (
              <FieldDescription>
                {S.chat.shortcuts.promptHint(SHORTCUT_PROMPT_MAX)}
              </FieldDescription>
            )}
          </Field>
        </FieldGroup>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={requestClose}>
            {S.common.cancel}
          </Button>
          <Button disabled={busy || unchanged} onClick={() => void save()}>
            {S.common.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
