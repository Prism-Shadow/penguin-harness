/**
 * The list's dialogs, on the kit: what a conversation's acts ask in (conversation-acts.tsx);
 * renaming a Workspace, a `Dialog` with one `Field` whose draft is the dialog's own; deleting a
 * Workspace or a parked draft, an `AlertDialog` that names what goes.
 */
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldLabel,
  Input,
} from "@prismshadow/penguin-kit";
import { useFormDraft, useGuardedClose } from "@prismshadow/penguin-ui";
import { S, useCloseOutsidePages, workspaceLabel } from "@prismshadow/penguin-web/internal";

import { draftSessionTitle } from "../chat";
import type { MainSidebarState } from "./main-sidebar-controller";
import { ConfirmDelete, Linger } from "./session-dialogs";

/** The workspace alias editor: same dialog-owned draft; a blank save is valid
    (the alias reverts to the directory basename). */
function RenameWorkspaceDialog(props: {
  open: boolean;
  /** The closing motion ended: the host unmounts the dialog. */
  onClosed: () => void;
  path: string;
  initialAlias: string;
  onRename: (alias: string) => void;
  onClose: () => void;
}) {
  const { open, onClosed, path, initialAlias, onRename, onClose } = props;
  const form = useFormDraft(initialAlias);
  const requestClose = useGuardedClose(onClose, form.scope);
  const finalFocus = useCloseOutsidePages(open && !form.dirty, onClose);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) requestClose();
      }}
      onOpenChangeComplete={(next) => {
        if (!next) onClosed();
      }}
    >
      <DialogContent className="sm:max-w-md" finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>{S.chat.renameWorkspace}</DialogTitle>
        </DialogHeader>
        {/* A form's submit: the browser does not submit mid-composition, so accepting an IME
            candidate with Enter does not save the raw pinyin. */}
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            onRename(form.draft);
          }}
        >
          <Field>
            <FieldLabel htmlFor="rename-workspace">{S.chat.renameWorkspaceLabel}</FieldLabel>
            <Input
              id="rename-workspace"
              value={form.draft}
              placeholder={workspaceLabel(path)}
              // The whole old name is chosen, so typing replaces it.
              onFocus={(e) => e.currentTarget.select()}
              maxLength={80}
              onChange={(e) => form.setDraft(e.target.value)}
            />
            <FieldDescription>{S.chat.renameWorkspaceHint}</FieldDescription>
          </Field>
          <DialogFooter className="mt-2">
            <Button type="button" variant="outline" onClick={requestClose}>
              {S.common.cancel}
            </Button>
            <Button type="submit">{S.common.save}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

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

      {/* Rename workspace (alias edit, the same dialog as rename chat): the alias
          replaces the directory basename as the group label; leaving it blank reverts to
          the basename — so an empty save is valid here, unlike the chat rename. */}
      <Linger value={renamingWorkspace}>
        {(workspace, open, closed) => (
          <RenameWorkspaceDialog
            key={workspace.path}
            open={open}
            onClosed={closed}
            path={workspace.path}
            initialAlias={workspaceAliasText}
            onRename={(alias) => confirmRenameWorkspace(alias)}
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
