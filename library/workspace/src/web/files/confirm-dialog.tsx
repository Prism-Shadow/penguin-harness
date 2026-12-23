/**
 * The Files panel's two dialog shapes on the kit. `ConfirmDialog` asks before something that
 * cannot be taken back (overwrite, delete, a conflicting save, discarding a draft): an alert
 * dialog whose action is the destructive or the primary button. `FormDialog` takes a name (a
 * rename, a new entry): a dialog holding a form, where Enter is the action's own submit. The kit
 * puts the focus on its field; with `autoFocus` that would happen before the dialog has noted where
 * the focus was, and closing it could not give the focus back.
 *
 * Neither closes itself on its action: the caller decides, exactly as it did before, because an
 * action can fail and leave the question open on what was typed. While `busy`, nothing closes
 * it and its action shows a spinner.
 */
import { useId, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Spinner,
} from "@prismshadow/penguin-kit";

interface DialogCommon {
  open: boolean;
  title: string;
  confirmLabel: string;
  cancelLabel: string;
  confirmDisabled?: boolean;
  busy?: boolean;
  onClose: () => void;
  onConfirm: () => void;
  children?: ReactNode;
}

function ActionLabel({ busy, label }: { busy: boolean; label: string }) {
  return (
    <>
      {busy && <Spinner />}
      {label}
    </>
  );
}

export function ConfirmDialog({
  open,
  title,
  confirmLabel,
  cancelLabel,
  confirmDisabled = false,
  busy = false,
  destructive = false,
  onClose,
  onConfirm,
  description,
  children,
}: DialogCommon & {
  /** A deletion or a discard: the action reads as destructive. */
  destructive?: boolean;
  /** The question's words. */
  description?: ReactNode;
}) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description !== undefined && (
            <AlertDialogDescription>{description}</AlertDialogDescription>
          )}
        </AlertDialogHeader>
        {children}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{cancelLabel}</AlertDialogCancel>
          <AlertDialogAction
            variant={destructive ? "destructive" : "default"}
            disabled={busy || confirmDisabled}
            onClick={onConfirm}
          >
            <ActionLabel busy={busy} label={confirmLabel} />
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function FormDialog({
  open,
  title,
  confirmLabel,
  cancelLabel,
  confirmDisabled = false,
  busy = false,
  onClose,
  onConfirm,
  children,
}: DialogCommon) {
  const formId = useId();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <DialogContent showCloseButton={false} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <form
          id={formId}
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (busy || confirmDisabled) return;
            onConfirm();
          }}
        >
          {children}
        </form>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />} disabled={busy}>
            {cancelLabel}
          </DialogClose>
          <Button type="submit" form={formId} disabled={busy || confirmDisabled}>
            <ActionLabel busy={busy} label={confirmLabel} />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
