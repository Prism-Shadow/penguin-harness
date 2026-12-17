/**
 * The list's dialogs, on the kit: renaming a conversation or a Workspace is a `Dialog` with one
 * `Field` whose draft is the dialog's own (closing with typed text runs the unsaved-changes
 * guard); deleting a conversation, a Workspace or a parked draft is an `AlertDialog` that names
 * what goes and stays open, locked, while the request is out.
 */
import { useRef, useState, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
  Spinner,
} from "@prismshadow/penguin-kit";
import { useFormDraft, useGuardedClose } from "@prismshadow/penguin-ui";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { S, workspaceLabel } from "@prismshadow/penguin-web/internal";
import { MessagingBindingModal } from "@prismshadow/penguin-web/internal-hub";

import { draftSessionTitle } from "../chat";
import type { MainSidebarState } from "./main-sidebar-controller";

/**
 * Keeps a dialog mounted through its closing motion: `children` gets the last value it was
 * opened with, whether it is open, and `closed` for the dialog's `onOpenChangeComplete`, which
 * unmounts it once the exit has played (DESIGN.md §Motion, presence).
 */
function Linger<T>({
  value,
  children,
}: {
  value: T | null;
  children: (value: T, open: boolean, closed: () => void) => ReactNode;
}) {
  const [kept, setKept] = useState<T | null>(value);
  if (value !== null && value !== kept) setKept(value);
  const shown = value ?? kept;
  if (shown === null) return null;
  return children(shown, value !== null, () => {
    if (value === null) setKept(null);
  });
}

/** The rename chat dialog: its draft is the dialog's own, so closing with typed
    text runs the unsaved-changes guard instead of dropping it silently. */
function RenameSessionDialog(props: {
  open: boolean;
  /** The closing motion ended: the host unmounts the dialog. */
  onClosed: () => void;
  session: SessionInfo;
  busy: boolean;
  /** Why the last rename did not land, with 「[报告问题]」 for a failure. */
  error: ReactNode;
  onRename: (title: string) => void;
  /** Clears the controller's rename error: the dialog edited the text again. */
  onEdit: () => void;
  onClose: () => void;
}) {
  const { open, onClosed, session, busy, error, onRename, onEdit, onClose } = props;
  const form = useFormDraft(session.title ?? "");
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });
  const blank = !form.draft.trim();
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
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{S.chat.renameSession}</DialogTitle>
        </DialogHeader>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && !blank) onRename(form.draft);
          }}
        >
          <Field data-invalid={error ? true : undefined}>
            <FieldLabel htmlFor="rename-session">{S.chat.renameSessionLabel}</FieldLabel>
            <Input
              id="rename-session"
              value={form.draft}
              autoFocus
              maxLength={120}
              aria-invalid={error ? true : undefined}
              onChange={(e) => {
                form.setDraft(e.target.value);
                if (error) onEdit();
              }}
            />
            {error ? <FieldError>{error}</FieldError> : null}
          </Field>
          {/* A submit button inside the form: Enter in the field saves, as Save does. */}
          <DialogFooter className="mt-6">
            <Button type="button" variant="outline" onClick={requestClose} disabled={busy}>
              {S.common.cancel}
            </Button>
            <Button type="submit" disabled={busy || blank}>
              {busy && <Spinner />}
              {S.common.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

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
      <DialogContent className="sm:max-w-md">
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
              autoFocus
              maxLength={80}
              onChange={(e) => form.setDraft(e.target.value)}
            />
            <FieldDescription>{S.chat.renameWorkspaceHint}</FieldDescription>
          </Field>
          <DialogFooter className="mt-6">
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

/**
 * A delete confirmation: names what goes, and while the request is out it stays open with
 * both buttons locked. It keeps its last words through its closing motion.
 */
function ConfirmDelete({
  open,
  title,
  body,
  busy = false,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  body: string | null;
  busy?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const shown = useRef("");
  if (body !== null) shown.current = body;
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{shown.current}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{S.common.cancel}</AlertDialogCancel>
          <Button variant="destructive" disabled={busy} onClick={onConfirm}>
            {busy && <Spinner />}
            {S.common.delete}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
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
      <Linger value={renamingSession}>
        {(session, open, closed) => (
          <RenameSessionDialog
            key={session.sessionId}
            open={open}
            onClosed={closed}
            session={session}
            busy={renameBusy}
            error={renameError}
            onRename={(title) => void confirmRename(title)}
            onEdit={() => setRenameError(null)}
            onClose={() => setRenamingSession(null)}
          />
        )}
      </Linger>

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

      {/* Delete chat */}
      <ConfirmDelete
        open={deletingSession !== null}
        title={S.chat.deleteSession}
        body={
          deletingSession
            ? S.chat.deleteSessionConfirm(deletingSession.title ?? S.chat.defaultSessionTitle)
            : null
        }
        busy={deletingBusy}
        onClose={() => setDeletingSession(null)}
        onConfirm={() => void confirmDeleteSession()}
      />

      {/* Delete workspace: the copy names how many active conversations will be archived, that
          the files on disk are untouched, and that unarchiving any of them brings the
          Workspace back. A failure keeps it open. */}
      <ConfirmDelete
        open={deletingWorkspace !== null}
        title={S.chat.deleteWorkspace}
        body={
          deletingWorkspace
            ? S.chat.deleteWorkspaceConfirm(deletingWorkspace.label, deletingWorkspace.count)
            : null
        }
        busy={deletingWorkspaceBusy}
        onClose={() => setDeletingWorkspace(null)}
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
        onConfirm={confirmDeleteDraft}
      />
    </>
  );
}
