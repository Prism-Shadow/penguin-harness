/**
 * What both Storage reviews share at the bottom: the foot — how much is chosen, the count and the
 * size together, and the one destructive button, Delete, off while nothing is chosen or a delete
 * runs — and the confirmation it opens, whose sentence is each review's own, since each says what
 * goes. The foot is a card under the page, outside what scrolls (`SettingsPageProps.foot`).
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
  InsetGroupContent,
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
    <InsetGroupContent>
      <div
        data-slot="storage-review-foot"
        className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5"
      >
        <p aria-live="polite" className="text-sm text-muted-foreground tabular-nums">
          {S.storage.selected(count, formatSize(bytes))}
        </p>
        <Button size="sm" variant="destructive" disabled={count === 0 || busy} onClick={onDelete}>
          {S.storage.delete}
        </Button>
      </div>
    </InsetGroupContent>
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
