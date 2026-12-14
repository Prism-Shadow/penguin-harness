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
import {
  Button,
  ReportDialog,
  toastError,
  toastSuccess,
  useClipboardWriter,
} from "@prismshadow/penguin-ui";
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
  if (open === null) return null;
  const t = S.leftovers;
  const paths = open.skipped.map((s) => s.path).join("\n");
  const permission = open.skipped.every((s) => s.code !== "EBUSY");
  const unlisted = open.skippedTotal - open.skipped.length;
  const copy = () => {
    void write(paths).then((ok) => (ok ? toastSuccess(t.copied) : toastError(t.copyFailed)));
  };
  return (
    <ReportDialog
      open
      onClose={close}
      title={t.title[open.subject]}
      description={
        <>
          <p>{permission ? t.permission(open.skippedTotal) : t.mixed(open.skippedTotal)}</p>
          {unlisted > 0 && <p>{t.more(unlisted)}</p>}
        </>
      }
      report={paths}
      reportLabel={t.label}
      actions={
        <>
          <Button size="sm" onClick={copy}>
            {t.copy}
          </Button>
          <Button size="sm" variant="primary" onClick={close}>
            {t.close}
          </Button>
        </>
      }
    />
  );
}
