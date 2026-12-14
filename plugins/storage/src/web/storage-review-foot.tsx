/**
 * What both Storage review flows share at the bottom: the foot — how much is chosen, the count
 * and the size together, and the one destructive button, Delete, off while nothing is chosen or a
 * delete runs — and the confirmation it opens, whose sentence is each flow's own, since each
 * says what goes. The foot is the pane's last row, ruled off and flush with the pane's edges (its
 * margins take back the pane's padding), where the Settings dialog draws a page's Save.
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
    <div
      data-slot="storage-review-foot"
      className="-mx-4 -mb-5 flex shrink-0 flex-wrap items-center justify-between gap-2 border-t px-4 py-3 sm:-mx-6 sm:-mb-6 sm:px-6"
    >
      <p aria-live="polite" className="text-sm text-muted-foreground tabular-nums">
        {S.storage.selected(count, formatSize(bytes))}
      </p>
      <Button
        size="sm"
        variant="destructive"
        disabled={count === 0 || busy}
        onClick={onDelete}
      >
        {S.storage.delete}
      </Button>
    </div>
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
