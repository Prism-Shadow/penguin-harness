/**
 * An archived Session opened by its URL — a link or a bookmark; archiving the conversation on
 * screen leaves it for a new chat instead — the stub the chat page shows in place of the
 * conversation. An archived conversation shows only its title and its time — the transcript is
 * not read until it is unarchived — so the stub says what it is (the title, when it was last
 * active, who opened it, in the archive page's words) and offers the two ways on: Unarchive,
 * which loads the conversation in place and returns it to the sidebar, and delete, which asks
 * first.
 */
import { useState } from "react";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { ArchiveIcon, Trash2Icon } from "@prismshadow/penguin-ui/icons";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  Button,
  ICON_SIZE,
  Pill,
} from "@prismshadow/penguin-ui/primitives";
import {
  S,
  api,
  formatDateTime,
  programSource,
  toastApiError,
} from "@prismshadow/penguin-web/internal";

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
    try {
      await api.deleteSession(session.sessionId);
      setConfirming(false);
      onDeleted(session);
    } catch (err) {
      toastApiError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full items-center justify-center overflow-y-auto px-4 py-10">
      <div className="flex w-full max-w-md flex-col items-center gap-3 text-center">
        <ArchiveIcon size={ICON_SIZE.sectionMark} className="text-fg-subtle" />
        <h2 className="max-w-full break-words text-base font-semibold text-fg">{title}</h2>
        <p className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-fg-muted">
          <span>{formatDateTime(session.lastActiveAt)}</span>
          <span aria-hidden>·</span>
          <Pill tone="neutral">{S.chat.sessionSource[source]}</Pill>
        </p>
        <p className="text-sm text-fg-muted">{S.chat.archivedStub.note}</p>
        <div className="mt-3 flex items-center gap-2">
          <Button variant="primary" disabled={busy} onClick={() => void unarchive()}>
            {S.chat.unarchiveSession}
          </Button>
          <button
            type="button"
            data-tooltip={S.common.delete}
            aria-label={S.chat.deleteSession}
            disabled={busy}
            onClick={() => setConfirming(true)}
            className="flex h-8 w-8 items-center justify-center text-fg-subtle transition-colors duration-150 hover:text-fg disabled:opacity-60"
          >
            <Trash2Icon size={ICON_SIZE.iconButton} />
          </button>
        </div>
      </div>
      <AlertDialog open={confirming} onClose={() => (busy ? undefined : setConfirming(false))}>
        <AlertDialogContent title={S.chat.deleteSession}>
          <AlertDialogBody>
            <p className="text-sm text-fg-muted">{S.chat.deleteSessionConfirm(title)}</p>
          </AlertDialogBody>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => (busy ? undefined : setConfirming(false))}
              disabled={busy}
            >
              {S.common.cancel}
            </AlertDialogCancel>
            <AlertDialogAction onClick={() => void remove()} disabled={busy}>
              {S.common.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
