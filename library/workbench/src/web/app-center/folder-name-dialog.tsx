/**
 * Renaming a folder: one field under the settings commit model. Save is live once the name,
 * trimmed, is new and not empty; the one field means Enter saves; closing with a changed name
 * asks before it is thrown away. The form is mounted only while the dialog is open, so it always
 * starts from the folder's current name.
 */
import { useId, useState } from "react";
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
  FieldLabel,
  Input,
} from "@prismshadow/penguin-kit";
import { useFormDraft, useGuardedClose } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";
import {
  DialogPresence,
  type DialogPresenceProps,
} from "@prismshadow/penguin-library-workspace/web/dialog-presence";

/** The layout's bound on a folder name, in characters (code points). */
export const FOLDER_NAME_MAX = 40;

export function FolderNameDialog({
  name,
  onSave,
  onClose,
}: {
  /** The folder's current name; null while the dialog is closed. */
  name: string | null;
  onSave: (name: string) => void;
  onClose: () => void;
}) {
  return (
    <DialogPresence when={name}>
      {(current, presence) => (
        <FolderNameForm name={current} onSave={onSave} onClose={onClose} {...presence} />
      )}
    </DialogPresence>
  );
}

function FolderNameForm({
  open = true,
  onOpenChangeComplete,
  name,
  onSave,
  onClose,
}: {
  name: string;
  onSave: (name: string) => void;
  onClose: () => void;
} & DialogPresenceProps) {
  const form = useFormDraft(name, { normalize: (value) => value.trim() });
  const requestClose = useGuardedClose(onClose, form.scope);
  const next = form.draft.trim();
  const valid = next !== "" && [...next].length <= FOLDER_NAME_MAX;
  // Checked on Save (the kit's Forms pattern); after the first press, as the name changes.
  const [submitted, setSubmitted] = useState(false);
  const error =
    !submitted || valid
      ? undefined
      : next === ""
        ? S.appCenter.folderNameRequired
        : S.appCenter.folderNameTooLong;
  const submit = () => {
    if (!form.dirty) return;
    setSubmitted(true);
    if (!valid) {
      document.getElementById(id)?.focus();
      return;
    }
    onSave(next);
    onClose();
  };
  const id = useId();
  return (
    <Dialog
      open={open}
      onOpenChangeComplete={onOpenChangeComplete}
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{S.appCenter.renameTitle}</DialogTitle>
        </DialogHeader>
        {/* One field: Enter saves, as Save does. */}
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="flex flex-col gap-4"
        >
          <Field data-invalid={error !== undefined || undefined}>
            <FieldLabel htmlFor={id}>{S.appCenter.folderNameLabel}</FieldLabel>
            <Input
              id={id}
              aria-invalid={error !== undefined || undefined}
              value={form.draft}
              // The whole old name is chosen, so typing replaces it.
              onFocus={(e) => e.currentTarget.select()}
              maxLength={FOLDER_NAME_MAX * 2}
              aria-describedby={`${id}-hint`}
              onChange={(e) => form.setDraft(e.target.value)}
            />
            <FieldDescription id={`${id}-hint`}>{S.appCenter.folderNameHint}</FieldDescription>
            {error !== undefined && <FieldError>{error}</FieldError>}
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={requestClose}>
              {S.common.cancel}
            </Button>
            <Button type="submit" disabled={!form.dirty}>
              {S.common.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
