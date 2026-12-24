/**
 * The dialogs a conversation's acts ask in, on the kit: renaming is a `Dialog` with one `Field`
 * whose draft is the dialog's own (closing with typed text runs the unsaved-changes guard);
 * deleting is an `AlertDialog` that names what goes and stays open, locked, while the request
 * is out.
 */
import { useRef, useState, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldError,
  FieldLabel,
  Input,
  Skeleton,
  Spinner,
} from "@prismshadow/penguin-kit";
import { useFormDraft, useGuardedClose } from "@prismshadow/penguin-ui";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { S, useCloseOutsidePages } from "@prismshadow/penguin-web/internal";

/**
 * Keeps a dialog mounted through its closing motion: `children` gets the last value it was
 * opened with, whether it is open, and `closed` for the dialog's `onOpenChangeComplete`, which
 * unmounts it once the exit has played (DESIGN.md §Motion, presence).
 */
export function Linger<T>({
  value,
  children,
}: {
  value: T | null;
  children: (value: T, open: boolean, closed: () => void) => ReactNode;
}) {
  const [kept, setKept] = useState<T | null>(value);
  if (value !== null && value !== kept) setKept(value);
  const shown = value ?? kept;
  if (shown === null) return null;
  return children(shown, value !== null, () => {
    if (value === null) setKept(null);
  });
}

/** The rename chat dialog: its draft is the dialog's own, so closing with typed
    text runs the unsaved-changes guard instead of dropping it silently. */
export function RenameSessionDialog(props: {
  open: boolean;
  /** The closing motion ended: the host unmounts the dialog. */
  onClosed: () => void;
  session: SessionInfo;
  busy: boolean;
  /** Why the last rename did not land, with 「[报告问题]」 for a failure. */
  error: ReactNode;
  onRename: (title: string) => void;
  /** Clears the host's rename error: the dialog edited the text again. */
  onEdit: () => void;
  onClose: () => void;
}) {
  const { open, onClosed, session, busy, error, onRename, onEdit, onClose } = props;
  const form = useFormDraft(session.title ?? "");
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });
  const finalFocus = useCloseOutsidePages(open && !busy && !form.dirty, onClose);
  const blank = !form.draft.trim();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) requestClose();
      }}
      onOpenChangeComplete={(next) => {
        if (!next) onClosed();
      }}
    >
      <DialogContent className="sm:max-w-md" finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>{S.chat.renameSession}</DialogTitle>
        </DialogHeader>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && !blank) onRename(form.draft);
          }}
        >
          <Field data-invalid={error ? true : undefined}>
            <FieldLabel htmlFor="rename-session">{S.chat.renameSessionLabel}</FieldLabel>
            <Input
              id="rename-session"
              value={form.draft}
              // The whole old name is chosen, so typing replaces it.
              onFocus={(e) => e.currentTarget.select()}
              maxLength={120}
              aria-invalid={error ? true : undefined}
              onChange={(e) => {
                form.setDraft(e.target.value);
                if (error) onEdit();
              }}
            />
            {error ? <FieldError>{error}</FieldError> : null}
          </Field>
          {/* A submit button inside the form: Enter in the field saves, as Save does. */}
          <DialogFooter className="mt-2">
            <Button type="button" variant="outline" onClick={requestClose} disabled={busy}>
              {S.common.cancel}
            </Button>
            <Button type="submit" disabled={busy || blank}>
              {busy && <Spinner />}
              {S.common.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * A delete confirmation: names what goes, and while the request is out it stays open with
 * both buttons locked. It keeps its last words through its closing motion.
 */
export function ConfirmDelete({
  open,
  title,
  body,
  counting = false,
  busy = false,
  onClose,
  onClosed,
  onConfirm,
}: {
  open: boolean;
  title: string;
  body: string | null;
  /** What goes is still being counted: the words only keep their place, and nothing can go yet. */
  counting?: boolean;
  busy?: boolean;
  onClose: () => void;
  /** The closing motion ended. */
  onClosed?: () => void;
  onConfirm: () => void;
}) {
  const shown = useRef("");
  if (body !== null) shown.current = body;
  const finalFocus = useCloseOutsidePages(open && !busy, onClose);
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
      onOpenChangeComplete={(next) => {
        if (!next) onClosed?.();
      }}
    >
      <AlertDialogContent finalFocus={finalFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {counting ? (
            <AlertDialogDescription render={<div />} aria-busy>
              <Skeleton>{shown.current}</Skeleton>
            </AlertDialogDescription>
          ) : (
            <AlertDialogDescription>{shown.current}</AlertDialogDescription>
          )}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{S.common.cancel}</AlertDialogCancel>
          <Button variant="destructive" disabled={busy || counting} onClick={onConfirm}>
            {busy && <Spinner />}
            {S.common.delete}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
