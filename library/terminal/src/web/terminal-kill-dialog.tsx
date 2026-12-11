/**
 * The confirmation before a shell is ended: the panel tab's ×, the standalone page's close
 * shortcut and the terminal.close keys all ask here first. Ending a shell cannot be undone (its
 * process and scrollback go with it), so it asks rather than offering Undo.
 */
import { TerminalSquareIcon } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";

export function KillShellDialog({
  shell,
  onCancel,
  onConfirm,
}: {
  /** The shell's name as its tab shows it; null while nothing is asked. */
  shell: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog open={shell !== null} onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogMedia className="bg-destructive/10 text-destructive">
            <TerminalSquareIcon />
          </AlertDialogMedia>
          <AlertDialogTitle>{S.dock.killConfirmTitle}</AlertDialogTitle>
          {shell !== null && (
            <AlertDialogDescription className="wrap-break-word">
              {S.dock.killConfirmBody(shell)}
            </AlertDialogDescription>
          )}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel variant="outline">{S.common.cancel}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm}>
            {S.terminal.killShell}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
