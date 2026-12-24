/**
 * What both Storage reviews share at the bottom: the foot — what is chosen, and the one destructive
 * button, off while nothing is chosen, the list is not settled or a delete runs — and the confirmation it opens. Their words
 * are each review's own, since each says what goes. The foot is a card under the page, outside what
 * scrolls (`SettingsPageProps.foot`).
 */
import { useId, useState } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Field,
  FieldLabel,
  Input,
  InsetGroupContent,
  Spinner,
} from "@prismshadow/penguin-kit";
import { S } from "./strings";

export function ReviewFoot({
  count,
  status,
  label,
  busy,
  onDelete,
}: {
  count: number;
  /** What is chosen, in words. */
  status: string;
  /** The button's words. */
  label: string;
  /** Nothing can be deleted now: a delete runs, or the rows are not the ones asked for yet. */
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
          {status}
        </p>
        <Button size="sm" variant="destructive" disabled={count === 0 || busy} onClick={onDelete}>
          {label}
        </Button>
      </div>
    </InsetGroupContent>
  );
}

/**
 * Asks before the delete, and runs it only from its own button. With `typed`, that button waits
 * until those words stand in the field. Nothing closes it while it runs.
 */
export function DeleteConfirm({
  open,
  title,
  body,
  label,
  typed,
  busy,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  body: string;
  /** The button's words: the verb and what goes. */
  label: string;
  /** What has to be typed first, when much goes at once. */
  typed?: string | undefined;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const [text, setText] = useState("");
  const [shown, setShown] = useState(open);
  // Each time it is asked, the field starts empty.
  if (shown !== open) {
    setShown(open);
    if (open) setText("");
  }
  const field = useId();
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
        {typed !== undefined && (
          <Field>
            <FieldLabel htmlFor={field} className="font-normal">
              {S.storage.typeToConfirm(typed)}
            </FieldLabel>
            <Input
              id={field}
              inputMode="numeric"
              autoComplete="off"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </Field>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{S.storage.cancel}</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={busy || (typed !== undefined && text.trim() !== typed)}
            onClick={onConfirm}
          >
            {busy && <Spinner />}
            {label}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
