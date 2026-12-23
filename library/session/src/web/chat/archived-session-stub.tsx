/**
 * An archived Session opened by its URL — a link or a bookmark; archiving the conversation on
 * screen leaves it for a new chat instead — the stub the chat page shows in place of the
 * conversation. An archived conversation shows only its title and its time — the transcript is
 * not read until it is unarchived — so the stub says what it is (the title, when it was last
 * active, who opened it, in the archive page's words; work that still goes on in it, first of all
 * an approval it waits for) and offers the two ways on: Unarchive,
 * which loads the conversation in place and returns it to the sidebar, and delete, which asks
 * first.
 */
import { useState } from "react";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { ArchiveIcon, Trash2Icon } from "lucide-react";
import {
  S,
  api,
  formatDateTime,
  programSource,
  sessionWork,
  showDeletionLeftovers,
  toastApiError,
  WorkMark,
} from "@prismshadow/penguin-web/internal";

import { leaveSession } from "../lib/leaving-session";
import { PaneState } from "./body/transcript-parts";

/**
 * The delete confirmation: the kit's AlertDialog, its destructive press the only way to the
 * deletion (`onConfirm`). It stays open while the request runs, and cannot be dismissed then.
 */
function DeleteConfirm({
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
    <AlertDialog open={open} onOpenChange={(next) => (next || busy ? undefined : onClose())}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{body}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{S.common.cancel}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={busy} onClick={onConfirm}>
            {S.common.delete}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function ArchivedSessionStub({
  session,
  onUnarchived,
  onDeleted,
}: {
  session: SessionInfo;
  /** The row the unarchive answered with: the page swaps it in and shows the conversation. */
  onUnarchived: (session: SessionInfo) => void;
  /** The Session is gone: the page leaves its URL. */
  onDeleted: (session: SessionInfo) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const title = session.title ?? S.chat.defaultSessionTitle;
  // Who opened it, in the archive page's words: the program, or a person (「用户」).
  const source = programSource(session) ?? "user";
  const work = sessionWork(session)?.kind;

  const unarchive = async () => {
    setBusy(true);
    try {
      const res = await api.patchSession(session.sessionId, { archived: false });
      onUnarchived(res.session);
    } catch (err) {
      toastApiError(err);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    const stay = leaveSession(session.sessionId);
    try {
      const answer = await api.deleteSession(session.sessionId);
      setConfirming(false);
      onDeleted(session);
      showDeletionLeftovers("session", answer);
    } catch (err) {
      stay();
      toastApiError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PaneState
        icon={<ArchiveIcon />}
        title={title}
        description={
          <span className="flex flex-col items-center gap-2">
            <span className="flex flex-wrap items-center justify-center gap-2 text-xs">
              <span>{formatDateTime(session.lastActiveAt)}</span>
              <Badge variant="secondary">{S.chat.sessionSource[source]}</Badge>
            </span>
            {work !== undefined && (
              <span className="flex items-center gap-1.5 text-foreground">
                <WorkMark kind={work} />
                {work === "approvals" ? S.chat.archivedStub.waiting : S.chat.archivedStub.running}
              </span>
            )}
            <span>{S.chat.archivedStub.note}</span>
          </span>
        }
      >
        <div className="flex items-center gap-2">
          <Button disabled={busy} onClick={() => void unarchive()}>
            {S.chat.unarchiveSession}
          </Button>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={S.chat.deleteSession}
                  disabled={busy}
                  onClick={() => setConfirming(true)}
                />
              }
            >
              <Trash2Icon />
            </TooltipTrigger>
            <TooltipContent>{S.common.delete}</TooltipContent>
          </Tooltip>
        </div>
      </PaneState>
      <DeleteConfirm
        open={confirming}
        title={S.chat.deleteSession}
        body={S.chat.deleteSessionConfirm(title)}
        busy={busy}
        onClose={() => setConfirming(false)}
        onConfirm={() => void remove()}
      />
    </>
  );
}
