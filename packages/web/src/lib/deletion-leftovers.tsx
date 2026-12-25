/**
 * A deletion that went through but left files behind: the server deleted the Session or the
 * Project — it is gone from every list — and named the files it was not allowed to remove
 * (another user's folder, a file a program holds open). This dialog says how many stayed and
 * why, and lists their paths, selectable and copyable in one press, so a person with the rights
 * can remove them by hand.
 *
 * Raised from wherever the deletion was asked (`showDeletionLeftovers`, a no-op for an answer
 * that names nothing) and drawn once at the app root (`DeletionLeftoversHost`), so it outlives
 * the confirmation dialog or the page that asked: deleting the open conversation navigates away.
 */
import { useStore } from "zustand/react";
import { createStore } from "zustand/vanilla";
import { useId } from "react";
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  Textarea,
} from "@prismshadow/penguin-kit";
import { toastError, toastSuccess, useClipboardWriter } from "@prismshadow/penguin-ui";
import type { SkippedPaths } from "@prismshadow/penguin-server/api";
import { S } from "./strings";

/** What was deleted: names the dialog's title. */
export type LeftoversSubject = "session" | "project";

interface Leftovers extends SkippedPaths {
  subject: LeftoversSubject;
}

const leftoversStore = createStore<{ open: Leftovers | null }>(() => ({ open: null }));

/**
 * Shows what a deletion left on disk, when its answer names anything: a 204 (undefined) and an
 * answer with nothing skipped show nothing. Answers from several deletions in a row add up.
 */
export function showDeletionLeftovers(
  subject: LeftoversSubject,
  answer: Partial<SkippedPaths> | undefined | void,
): void {
  const skipped = answer?.skipped ?? [];
  if (skipped.length === 0) return;
  const total = answer?.skippedTotal ?? skipped.length;
  const open = leftoversStore.getState().open;
  leftoversStore.setState({
    open:
      open === null
        ? { subject, skipped, skippedTotal: total }
        : {
            subject: open.subject,
            skipped: [...open.skipped, ...skipped],
            skippedTotal: open.skippedTotal + total,
          },
  });
}

const close = (): void => leftoversStore.setState({ open: null });

/** The leftovers dialog: mount once, at the app root. */
export function DeletionLeftoversHost() {
  const open = useStore(leftoversStore, (s) => s.open);
  const write = useClipboardWriter();
  const pathsId = useId();
  if (open === null) return null;
  const t = S.leftovers;
  const paths = open.skipped.map((s) => s.path).join("\n");
  const permission = open.skipped.every((s) => s.code !== "EBUSY");
  const unlisted = open.skippedTotal - open.skipped.length;
  const copy = () => {
    void write(paths).then((ok) => (ok ? toastSuccess(t.copied) : toastError(t.copyFailed)));
  };
  return (
    <Dialog open onOpenChange={(next) => !next && close()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t.title[open.subject]}</DialogTitle>
          <DialogDescription>
            {permission ? t.permission(open.skippedTotal) : t.mixed(open.skippedTotal)}
            {unlisted > 0 && <> {t.more(unlisted)}</>}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-2">
          <Label htmlFor={pathsId}>{t.label}</Label>
          {/* Read-only but selectable: a person can copy one path, or all of them at once. */}
          <Textarea
            id={pathsId}
            readOnly
            value={paths}
            rows={Math.min(8, Math.max(3, open.skipped.length))}
            wrap="off"
            spellCheck={false}
            variant="code"
            className="resize-none"
            onFocus={(event) => event.currentTarget.select()}
          />
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={copy}>
            {t.copy}
          </Button>
          <Button onClick={close}>{t.close}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
