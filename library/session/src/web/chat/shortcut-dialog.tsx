import { useId, useState } from "react";
import { CircleHelpIcon } from "lucide-react";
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
  Popover,
  PopoverContent,
  PopoverTrigger,
  Textarea,
} from "@prismshadow/penguin-kit";
import { useFormDraft, useGuardedClose } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";
import {
  SHORTCUT_PROMPT_MAX,
  SHORTCUT_TITLE_MAX,
  shortcutDraftError,
  type ShortcutDraft,
} from "./user-shortcuts";

/**
 * The create / edit dialog. It opens on the shortcut being edited, or on a new one already
 * filled from the composer — that prefill is where it starts, so closing it untouched asks
 * nothing, and a valid new shortcut can be saved as it stands. Save waits for its write: a
 * refused one leaves the dialog open with what was typed.
 */
export function ShortcutDialog({
  opening,
  onClose,
  onSave,
}: {
  opening: ShortcutDraft;
  onClose: () => void;
  onSave: (draft: ShortcutDraft) => Promise<boolean>;
}) {
  const form = useFormDraft(opening, {
    normalize: (d) => ({ id: d.id, title: d.title.trim(), prompt: d.prompt.trim() }),
  });
  const draft = form.draft;
  const [busy, setBusy] = useState(false);
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });
  const editing = draft.id !== null;
  const draftError = shortcutDraftError(draft);
  // A new shortcut is a change on its own; an edit has to change something.
  const canSave = draftError === null && (!editing || form.dirty) && !busy;

  const save = async () => {
    if (!canSave) return;
    setBusy(true);
    // On success the host closes the dialog; a refused write leaves the typing as it was.
    if (!(await onSave(draft))) setBusy(false);
  };

  const titleId = useId();
  const promptId = useId();
  const titleError =
    draftError === "titleTooLong" ? S.chat.shortcuts.titleTooLong(SHORTCUT_TITLE_MAX) : null;
  const promptError =
    draftError === "promptTooLong" ? S.chat.shortcuts.promptTooLong(SHORTCUT_PROMPT_MAX) : null;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) requestClose();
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
            <div className="flex items-center gap-1">
              <FieldLabel htmlFor={promptId}>{S.chat.shortcuts.promptLabel}</FieldLabel>
              {/* p4: InfoPopover */}
              <Popover>
                <PopoverTrigger
                  openOnHover
                  delay={150}
                  render={
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={S.common.moreInfoAbout(S.chat.shortcuts.promptLabel)}
                      className="size-4 rounded-full text-muted-foreground hover:text-foreground"
                    />
                  }
                >
                  <CircleHelpIcon className="size-3.5" />
                </PopoverTrigger>
                <PopoverContent className="w-auto max-w-80 text-xs">
                  {S.chat.shortcuts.promptInfo}
                </PopoverContent>
              </Popover>
            </div>
            <Textarea
              id={promptId}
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
          <Button disabled={!canSave} onClick={() => void save()}>
            {S.common.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
