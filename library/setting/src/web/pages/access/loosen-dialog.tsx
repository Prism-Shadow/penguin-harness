/**
 * The question before a change that lets Agents do more. What it opens is its description, so a
 * screen reader hears it with the title; its words stay until the dialog is gone from the screen.
 */
import { useState, type ReactNode } from "react";
import { AlertDialogDescription } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import { ConfirmDialog } from "../../settings-kit";
import { loosened, type PermissionKey, type Start } from "./permissions";
import { T } from "./strings";

export interface LoosenQuestion {
  title: string;
  /** The button that goes through with it. */
  yes: string;
  /** What holds now and what will; or a sentence, where that is not known. */
  change: { from: Start; to: Start } | string;
  go: () => void;
  /** It was turned down. */
  stay?: () => void;
}

/** What `to` lets through that `from` held, a line for each way it does. */
function linesOf({ from, to }: { from: Start; to: Start }): string[] {
  const what = loosened(from, to);
  const line = (say: (names: string) => string, keys: readonly PermissionKey[]) =>
    keys.length === 0 ? [] : [say(T.loosen.list(keys.map((key) => T.may[key])))];
  return [
    ...line(T.loosen.opened, what.opened),
    ...line(T.loosen.unasked, what.unasked),
    ...line(T.loosen.asked, what.asked),
    ...line(T.loosen.unattended, what.unattended),
    ...(what.hidden ? [T.loosen.hidden] : []),
  ];
}

export function LoosenDialog({
  question,
  onClose,
}: {
  question: LoosenQuestion | null;
  /** The answer was given, either way. */
  onClose: () => void;
}) {
  const [shown, setShown] = useState(question);
  if (question !== null && question !== shown) setShown(question);
  if (shown === null) return null;
  const { title, yes, change, go, stay } = shown;
  const body: ReactNode =
    typeof change === "string" ? (
      <p>{change}</p>
    ) : (
      <ul className="flex list-disc flex-col gap-1 ps-4">
        {linesOf(change).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    );
  return (
    <ConfirmDialog
      open={question !== null}
      title={title}
      tone="default"
      onClose={() => {
        onClose();
        stay?.();
      }}
      onConfirm={() => {
        onClose();
        go();
      }}
      confirmLabel={yes}
      cancelLabel={S.common.cancel}
    >
      <AlertDialogDescription render={<div className="flex flex-col gap-3" />}>
        {body}
        <p>{T.loosen.everyone}</p>
      </AlertDialogDescription>
    </ConfirmDialog>
  );
}
