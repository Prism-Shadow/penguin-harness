/**
 * The question before a change that lets Agents do more. What it opens is its description, so a
 * screen reader hears it with the title; its words stay until the dialog is gone from the screen.
 */
import { useState } from "react";
import { AlertDialogDescription } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import { ConfirmDialog } from "../../settings-kit";
import type { Looser } from "./guard";
import type { PermissionKey } from "./permissions";
import { T } from "./strings";

export interface LoosenQuestion {
  title: string;
  /** The button that goes through with it. */
  yes: string;
  /** What it lets through, a line each. */
  lines: readonly string[];
  /** Whom it reaches, and where. */
  reach: string;
  answer: (yes: boolean) => void;
}

/** So many paths are named; the rest are counted. */
const NAMED = 5;

/** What a change lets through, a line for each way it does. */
export function linesOf({ level, unmasked, temp, drives, holder }: Looser): string[] {
  const line = (say: (names: string) => string, keys: readonly PermissionKey[]) =>
    keys.length === 0 ? [] : [say(T.loosen.list(keys.map((key) => T.may[key])))];
  const byLevel =
    level === null
      ? []
      : typeof level === "string"
        ? [T.loosen[level]]
        : [
            ...line(T.loosen.opened, level.opened),
            ...line(T.loosen.unasked, level.unasked),
            ...line(T.loosen.asked, level.asked),
            ...line(T.loosen.unattended, level.unattended),
            ...(level.hidden ? [T.loosen.hidden] : []),
          ];
  return [
    ...byLevel,
    ...(unmasked.length === 0
      ? []
      : [T.loosen.unmasked(unmasked.slice(0, NAMED), Math.max(0, unmasked.length - NAMED))]),
    ...(temp ? [T.loosen.temp] : []),
    ...(drives ? [T.loosen.drives] : []),
    ...(holder === null ? [] : [T.loosen.holder(holder)]),
  ];
}

export function LoosenDialog({ question }: { question: LoosenQuestion | null }) {
  const [shown, setShown] = useState(question);
  if (question !== null && question !== shown) setShown(question);
  if (shown === null) return null;
  const { title, yes, lines, reach, answer } = shown;
  return (
    <ConfirmDialog
      open={question !== null}
      title={title}
      tone="default"
      onClose={() => answer(false)}
      onConfirm={() => answer(true)}
      confirmLabel={yes}
      cancelLabel={S.common.cancel}
    >
      <AlertDialogDescription render={<div className="flex flex-col gap-3" />}>
        <ul className="flex list-disc flex-col gap-1 ps-4 wrap-anywhere">
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p>{reach}</p>
      </AlertDialogDescription>
    </ConfirmDialog>
  );
}
