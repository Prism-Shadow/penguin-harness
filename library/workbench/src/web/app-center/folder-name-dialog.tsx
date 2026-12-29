/** Renaming a folder: Save is on once the name has changed. */
import { useId, useState, type ComponentProps } from "react";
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
  useFormDraft,
  useGuardedClose,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import {
  DialogPresence,
  type DialogPresenceProps,
} from "@prismshadow/penguin-library-workspace/web/dialog-presence";

/** The layout's bound on a folder name, in characters (code points). */
const FOLDER_NAME_MAX = 40;

/** Whether a trimmed name can be a folder's. */
export const isFolderName = (name: string) => name !== "" && [...name].length <= FOLDER_NAME_MAX;

/** A folder's name; what is wrong with it is said once it was pressed Save or Create on (`checked`). */
export function FolderNameField({
  checked,
  value,
  ...input
}: { id: string; value: string; checked: boolean } & Pick<
  ComponentProps<typeof Input>,
  "onFocus" | "onChange"
>) {
  const name = value.trim();
  const error =
    !checked || isFolderName(name)
      ? undefined
      : name === ""
        ? S.appCenter.folderNameRequired
        : S.appCenter.folderNameTooLong;
  const hint = `${input.id}-hint`;
  return (
    <Field data-invalid={error !== undefined || undefined}>
      <FieldLabel htmlFor={input.id}>{S.appCenter.folderNameLabel}</FieldLabel>
      <Input
        {...input}
        aria-invalid={error !== undefined || undefined}
        value={value}
        maxLength={FOLDER_NAME_MAX * 2}
        aria-describedby={hint}
      />
      <FieldDescription id={hint}>{S.appCenter.folderNameHint}</FieldDescription>
      {error !== undefined && <FieldError>{error}</FieldError>}
    </Field>
  );
}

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
  const [submitted, setSubmitted] = useState(false);
  const submit = () => {
    if (!form.dirty) return;
    setSubmitted(true);
    if (!isFolderName(next)) {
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
          <FolderNameField
            id={id}
            value={form.draft}
            checked={submitted}
            // The whole old name is chosen, so typing replaces it.
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => form.setDraft(e.target.value)}
          />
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
