/**
 * The question before a conversation is forked at a reply, since a fork copies it whole. The button
 * under the reply and the right-click menu both ask it.
 */
import { useState, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";

import type { ForkTarget } from "./task-stats-line";

export function useForkQuestion(onFork: ((target: ForkTarget) => Promise<void>) | undefined): {
  ask: (target: ForkTarget) => void;
  /** The fork is on its way. */
  forking: boolean;
  question: ReactNode;
} {
  // Stays until the dialog has closed: every reply has this, and few are asked about.
  const [target, setTarget] = useState<ForkTarget | null>(null);
  const [open, setOpen] = useState(false);
  const [forking, setForking] = useState(false);
  return {
    ask: (at) => {
      setTarget(at);
      setOpen(true);
    },
    forking,
    question: onFork && target && (
      <AlertDialog
        open={open}
        onOpenChange={setOpen}
        onOpenChangeComplete={(shown) => {
          if (!shown) setTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{S.chat.forkSession}</AlertDialogTitle>
            <AlertDialogDescription>{S.chat.forkSessionConfirmBody}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{S.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              disabled={forking}
              onClick={() => {
                setOpen(false);
                setForking(true);
                void onFork(target).finally(() => setForking(false));
              }}
            >
              {S.chat.forkSessionConfirmAction}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    ),
  };
}
