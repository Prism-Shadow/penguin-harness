/**
 * The Files panel's dialog that takes a name (a rename, a new entry): a dialog holding a form, where
 * Enter is the action's own submit. The kit puts the focus on its field; with `autoFocus` that would
 * happen before the dialog has noted where the focus was, and closing it could not give it back.
 *
 * It does not close itself on its action: the caller decides, because an action can fail and leave
 * the question open on what was typed. While `busy`, nothing closes it and its action shows a spinner.
 */
import { useId, type ReactNode } from "react";
import {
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
