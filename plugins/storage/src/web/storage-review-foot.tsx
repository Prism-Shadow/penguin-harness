/**
 * What both Storage review dialogs share at the bottom: the footer — how much is chosen, the count
 * and the size together, and the one destructive button, Delete, off while nothing is chosen or a
 * delete runs — and the confirmation it opens, whose sentence is each dialog's own, since each
 * says what goes.
 */
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  DialogFooter,
  Spinner,
} from "@prismshadow/penguin-kit";
import { formatSize } from "./storage-format";
import { S } from "./strings";

export function ReviewFoot({
  count,
  bytes,
  busy,
  onDelete,
}: {
  count: number;
  bytes: number;
  busy: boolean;
  onDelete: () => void;
}) {
  return (
    <DialogFooter className="m-0 shrink-0 items-center rounded-none border-t px-6 py-3">
      <p
        aria-live="polite"
        className="text-sm text-muted-foreground tabular-nums sm:me-auto"
      >
        {S.storage.selected(count, formatSize(bytes))}
      </p>
      <Button
        size="sm"
        variant="destructive"
        disabled={count === 0 || busy}
        onClick={onDelete}
        className="max-sm:w-full"
      >
        {S.storage.delete}
      </Button>
    </DialogFooter>
  );
}

/** Asks before the delete, and runs it only from its own Delete. Nothing closes it while it runs. */
export function DeleteConfirm({
  open,
  title,
  body,
  busy,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  body: string;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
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
          <AlertDialogDescription>{body}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel size="sm" disabled={busy}>
            {S.storage.cancel}
          </AlertDialogCancel>
          <Button size="sm" variant="destructive" disabled={busy} onClick={onConfirm}>
            {busy && <Spinner />}
            {S.storage.delete}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
