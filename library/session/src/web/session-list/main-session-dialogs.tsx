import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  useFormDraft,
  useGuardedClose,
} from "@prismshadow/penguin-ui/primitives";
import type { ReactNode } from "react";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { S, workspaceLabel } from "@prismshadow/penguin-web/internal";
import { MessagingBindingModal } from "@prismshadow/penguin-web/internal-hub";

import { draftSessionTitle } from "../chat";
import type { MainSidebarState } from "./main-sidebar-controller";

/** The rename chat dialog: its draft is the dialog's own, so closing with typed
    text runs the unsaved-changes guard instead of dropping it silently. */
function RenameSessionDialog(props: {
  session: SessionInfo;
  busy: boolean;
  /** Why the last rename did not land, with 「[报告问题]」 for a failure. */
  error: ReactNode;
  onRename: (title: string) => void;
  /** Clears the controller's rename error: the dialog edited the text again. */
  onEdit: () => void;
  onClose: () => void;
}) {
  const { session, busy, error, onRename, onEdit, onClose } = props;
  const form = useFormDraft(session.title ?? "");
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });
  const submit = () => {
    if (busy || !form.draft.trim()) return;
    onRename(form.draft);
  };
  return (
    <Dialog open onClose={requestClose}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{S.chat.renameSession}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <Input
            size="sm"
            label={S.chat.renameSessionLabel}
            value={form.draft}
            error={error ?? undefined}
            autoFocus
            maxLength={120}
            onChange={(e) => {
              form.setDraft(e.target.value);
              if (error) onEdit();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && form.draft.trim() && !busy) submit();
            }}
          />
        </DialogBody>
        <DialogFooter>
          <Button size="sm" onClick={requestClose} disabled={busy}>
            {S.common.cancel}
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={busy || !form.draft.trim()}
            onClick={submit}
          >
            {S.common.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The workspace alias editor: same dialog-owned draft; a blank save is valid
    (the alias reverts to the directory basename), like the controller's original. */
function RenameWorkspaceDialog(props: {
  path: string;
  initialAlias: string;
  onRename: (alias: string) => void;
  onClose: () => void;
}) {
  const { path, initialAlias, onRename, onClose } = props;
  const form = useFormDraft(initialAlias);
  const requestClose = useGuardedClose(onClose, form.scope);
  const submit = () => onRename(form.draft);
  return (
    <Dialog open onClose={requestClose}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{S.chat.renameWorkspace}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <Input
            size="sm"
            label={S.chat.renameWorkspaceLabel}
            hint={S.chat.renameWorkspaceHint}
            value={form.draft}
            placeholder={workspaceLabel(path)}
            autoFocus
            maxLength={80}
            onChange={(e) => form.setDraft(e.target.value)}
            onKeyDown={(e) => {
              // isComposing guard (the repo's IME convention, cf. workspace-select.tsx):
              // accepting a Chinese candidate fires Enter, which would save the raw pinyin.
              if (e.key === "Enter" && !e.nativeEvent.isComposing) submit();
            }}
          />
        </DialogBody>
        <DialogFooter>
          <Button size="sm" onClick={requestClose}>
            {S.common.cancel}
          </Button>
          <Button size="sm" variant="primary" onClick={submit}>
            {S.common.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function renderMainSessionDialogs(scope: MainSidebarState) {
  const {
    replace,
    sessions,
    renamingSession,
    setRenamingSession,
    renameBusy,
    renameError,
    setRenameError,
    deletingWorkspace,
    setDeletingWorkspace,
    deletingWorkspaceBusy,
    deletingSession,
    setDeletingSession,
    deletingBusy,
    deletingDraft,
    setDeletingDraft,
    messagingSession,
    setMessagingSession,
    renamingWorkspace,
    setRenamingWorkspace,
    workspaceAliasText,
    confirmRename,
    confirmDeleteSession,
    confirmDeleteDraft,
    confirmRenameWorkspace,
    confirmDeleteWorkspace,
  } = scope;
  return (
    <>
      {/* Rename chat */}
      {renamingSession !== null && (
        <RenameSessionDialog
          session={renamingSession}
          busy={renameBusy}
          error={renameError}
          onRename={(title) => void confirmRename(title)}
          onEdit={() => setRenameError(null)}
          onClose={() => setRenamingSession(null)}
        />
      )}

      {/* Messaging binding dialog (row menu "Messaging binding…"): the row indicator
          updates in place from the dialog's own save/unbind outcome. */}
      {messagingSession && (
        <MessagingBindingModal
          sessionId={messagingSession.sessionId}
          onClose={() => setMessagingSession(null)}
          onChanged={(sessionId, channel) => {
            const current = sessions.find((x) => x.sessionId === sessionId);
            if (!current) return;
            const updated = { ...current };
            if (channel !== null) updated.messagingChannel = channel;
            else delete updated.messagingChannel;
            replace(updated);
          }}
        />
      )}

      {/* Rename workspace (alias edit, same Modal + Input idiom as rename chat): the alias
          replaces the directory basename as the group label; leaving it blank reverts to
          the basename — so an empty save is valid here, unlike the chat rename. */}
      {renamingWorkspace !== null && (
        <RenameWorkspaceDialog
          path={renamingWorkspace.path}
          initialAlias={workspaceAliasText}
          onRename={(alias) => confirmRenameWorkspace(alias)}
          onClose={() => setRenamingWorkspace(null)}
        />
      )}

      {/* Delete chat confirmation (shared AlertDialog) */}
      <AlertDialog
        open={deletingSession !== null}
        onClose={() => (deletingBusy ? undefined : setDeletingSession(null))}
      >
        <AlertDialogContent title={S.chat.deleteSession}>
          <AlertDialogBody>
            <p className="text-sm text-gray-600 dark:text-gray-300">
              {deletingSession
                ? S.chat.deleteSessionConfirm(deletingSession.title ?? S.chat.defaultSessionTitle)
                : ""}
            </p>
          </AlertDialogBody>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => (deletingBusy ? undefined : setDeletingSession(null))}
              disabled={deletingBusy}
            >
              {S.common.cancel}
            </AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmDeleteSession()} disabled={deletingBusy}>
              {S.common.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete-workspace confirmation (shared AlertDialog): the copy names how many active
          conversations will be archived, that the files on disk are untouched, and that
          unarchiving any of them brings the Workspace back. Busy while the archive request is
          out; a failure keeps it open. */}
      <AlertDialog
        open={deletingWorkspace !== null}
        onClose={() => (deletingWorkspaceBusy ? undefined : setDeletingWorkspace(null))}
      >
        <AlertDialogContent title={S.chat.deleteWorkspace}>
          <AlertDialogBody>
            <p className="text-sm text-gray-600 dark:text-gray-300">
              {deletingWorkspace
                ? S.chat.deleteWorkspaceConfirm(deletingWorkspace.label, deletingWorkspace.count)
                : ""}
            </p>
          </AlertDialogBody>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => (deletingWorkspaceBusy ? undefined : setDeletingWorkspace(null))}
              disabled={deletingWorkspaceBusy}
            >
              {S.common.cancel}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void confirmDeleteWorkspace()}
              disabled={deletingWorkspaceBusy}
            >
              {S.common.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete parked-draft confirmation: purely local (localStorage entry), but the typed
          content is gone for good, which deserves the same explicit stop as a session. */}
      <AlertDialog open={deletingDraft !== null} onClose={() => setDeletingDraft(null)}>
        <AlertDialogContent title={S.chat.deleteDraft}>
          <AlertDialogBody>
            <p className="text-sm text-gray-600 dark:text-gray-300">
              {deletingDraft
                ? S.chat.deleteDraftConfirm(
                    draftSessionTitle(deletingDraft) || S.chat.draftUntitled,
                  )
                : ""}
            </p>
          </AlertDialogBody>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setDeletingDraft(null)}>
              {S.common.cancel}
            </AlertDialogCancel>
            <AlertDialogAction onClick={confirmDeleteDraft}>{S.common.delete}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
