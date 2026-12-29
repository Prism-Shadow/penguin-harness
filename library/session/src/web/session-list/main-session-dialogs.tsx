/** The list's dialogs: what a conversation's acts ask in, a folder's name, and two deletions. */
import { S, workspaceLabel } from "@prismshadow/penguin-web/internal";

import { draftSessionTitle } from "../chat";
import type { MainSidebarState } from "./main-sidebar-controller";
import { ConfirmDelete, Linger, RenameDialog } from "./session-dialogs";

export function renderMainSessionDialogs(scope: MainSidebarState) {
  const {
    conversationDialogs,
    settleFocus,
    deletingWorkspace,
    closeDeleteWorkspace,
    deletingWorkspaceBusy,
    deletingDraft,
    setDeletingDraft,
    renamingWorkspace,
    setRenamingWorkspace,
    workspaceAliasText,
    confirmDeleteDraft,
    confirmRenameWorkspace,
    confirmDeleteWorkspace,
  } = scope;
  return (
    <>
      {conversationDialogs}

      {/* A blank name is fine here: the folder shows its directory's again. */}
      <Linger value={renamingWorkspace}>
        {(workspace, open, closed) => (
          <RenameDialog
            key={workspace.path}
            id="rename-workspace"
            open={open}
            onClosed={closed}
            title={S.chat.renameWorkspace}
            label={S.chat.renameWorkspaceLabel}
            name={workspaceAliasText}
            maxLength={80}
            placeholder={workspaceLabel(workspace.path)}
            hint={S.chat.renameWorkspaceHint}
            onRename={confirmRenameWorkspace}
            onClose={() => setRenamingWorkspace(null)}
          />
        )}
      </Linger>

      {/* Delete workspace: the copy names how many active conversations will be archived and how
          many of them are at work, that the files on disk are untouched, and that unarchiving any of
          them brings the Workspace back. A failure keeps it open. */}
      <ConfirmDelete
        open={deletingWorkspace !== null}
        title={S.chat.deleteWorkspace}
        body={
          deletingWorkspace
            ? S.chat.deleteWorkspaceConfirm(
                deletingWorkspace.label,
                deletingWorkspace.count,
                deletingWorkspace.running,
                deletingWorkspace.waiting,
              )
            : null
        }
        counting={deletingWorkspace?.counting}
        busy={deletingWorkspaceBusy}
        onClose={closeDeleteWorkspace}
        onClosed={settleFocus}
        onConfirm={() => void confirmDeleteWorkspace()}
      />

      {/* Delete parked draft: purely local, but the typed content is gone for good. */}
      <ConfirmDelete
        open={deletingDraft !== null}
        title={S.chat.deleteDraft}
        body={
          deletingDraft
            ? S.chat.deleteDraftConfirm(draftSessionTitle(deletingDraft) || S.chat.draftUntitled)
            : null
        }
        onClose={() => setDeletingDraft(null)}
        onClosed={settleFocus}
        onConfirm={confirmDeleteDraft}
      />
    </>
  );
}
