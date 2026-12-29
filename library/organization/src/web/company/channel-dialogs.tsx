/**
 * The dialogs a channel needs: creating one (its name, then the purpose; the id is made from the
 * name on Create and stands folded for whoever wants their own) from the channel list's header, and
 * the two one-field edits its header menu opens — rename and purpose. Failures stay inside the
 * dialog: a rejected id opens the fold and lands under its field, anything else in a strip above
 * the footer, so the fields never sit disabled behind a toast that has already gone. Closing a
 * dialog with what was typed asks first. An edit cannot be closed while its write is in flight; the
 * new channel can, and a message then says how it ended.
 *
 * Plus the join prompt, which both entry points into joining raise — the channel view's
 * "you are not a member" notice and the sidebar row's own Join — so the two cannot ask
 * different questions.
 */
import { useState, type ReactNode } from "react";
import {
  DialogPresence,
  type DialogPresenceProps,
} from "@prismshadow/penguin-library-workspace/web/dialog-presence";

import type { OrgChannelItem } from "@prismshadow/penguin-library-organization/types";
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FieldGroup,
  Spinner,
  discardUnsaved,
  useFormDraft,
  useGuardedClose,
} from "@prismshadow/penguin-kit";
import {
  api,
  S,
  apiErrorText,
  failureNode,
  focusFirstInvalid,
} from "@prismshadow/penguin-web/internal";

import {
  SemanticIdDetails,
  RestoredDraft,
  sayNotCreated,
  useCreateDraft,
  useCreateRun,
  useSemanticId,
} from "@prismshadow/penguin-web/features/semantic-id";

import { channelIdProblem, type ChannelIdProblem } from "./channel-list";

import { ConfirmDialog, TextField } from "./form-fields";
import { ErrorLine } from "./shared";

/** A form dialog's frame: the kit Dialog, closed only through the guarded close. */
function FormDialog({
  presence,
  title,
  requestClose,
  footer,
  children,
}: {
  presence: Required<DialogPresenceProps>;
  title: string;
  requestClose: () => void;
  footer: ReactNode;
  children: ReactNode;
}) {
  return (
    <Dialog
      {...presence}
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {children}
        <DialogFooter>{footer}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** What the id field says about what was typed, in the reader's language. */
function idProblemText(problem: ChannelIdProblem): string {
  if (problem === "reserved") return S.company.channels.idReserved;
  if (problem === "taken") return S.company.channels.idTaken;
  return S.company.channels.idHint;
}

interface NewChannelDialogProps {
  open: boolean;
  projectId: string;
  orgId: string;
  /** Every channel id the listing holds, so a duplicate is refused before it collides. */
  taken: readonly string[];
  onClose: () => void;
  /** `away`: the person closed the dialog before the answer came, so nobody goes to the channel. */
  onCreated: (channel: OrgChannelItem, away: boolean) => void;
}

export function NewChannelDialog({ open, ...props }: NewChannelDialogProps) {
  // Mounted only while open (and through its exit): every opening starts anew.
  return (
    <DialogPresence when={open}>
      {(_, presence) => <NewChannelForm {...props} presence={presence} />}
    </DialogPresence>
  );
}

function NewChannelForm({
  presence,
  projectId,
  orgId,
  taken,
  onClose,
  onCreated,
}: Omit<NewChannelDialogProps, "open"> & { presence: Required<DialogPresenceProps> }) {
  const form = useCreateDraft(`channel/${projectId}/${orgId}`, {
    channelId: "",
    name: "",
    purpose: "",
  });
  const { channelId, name, purpose } = form.draft;
  /** What the server refused about the id; cleared by the next edit of it. */
  const [refusedId, setRefusedId] = useState<string | undefined>(undefined);
  const [formError, setFormError] = useState<ReactNode>(null);
  const run = useCreateRun(form);
  const { busy } = run;
  const askClose = useGuardedClose(onClose, form.scope);
  const requestClose = () => run.leave(askClose, onClose);
  const ids = useSemanticId({ typed: channelId, name, kind: "channel", taken });
  const id = channelId.trim();
  // The id is made from the name; a typed one is checked.
  const problem = channelIdProblem(id, taken);
  const nameMissing = name.trim() === "" && id === "";
  // Checked on Create (the kit's Forms pattern); after the first press, as the id changes.
  const [submitted, setSubmitted] = useState(false);
  const idError = refusedId ?? (submitted && problem !== null ? idProblemText(problem) : undefined);

  const submit = async () => {
    if (busy) return;
    setSubmitted(true);
    if (problem !== null || nameMissing) {
      // The field marks itself invalid on this render; put the caret in it.
      focusFirstInvalid();
      return;
    }
    const current = run.start();
    setFormError(null);
    try {
      const created = await ids.create(
        (made) =>
          api.createOrgChannel(projectId, orgId, {
            channelId: made,
            ...(name.trim() !== "" ? { name: name.trim() } : {}),
            ...(purpose.trim() !== "" ? { purpose: purpose.trim() } : {}),
          }),
        current,
      );
      // Saved: forget the form now, not at unmount. The sidebar opens the new channel next, and the
      // leave guard would hold that over a form with nothing left unsaved.
      if (!current.left) discardUnsaved(form.scope);
      onCreated(created, current.left);
    } catch (e) {
      if (current.left) {
        sayNotCreated(current, name.trim() || ids.value, e, "a channel could not be created");
        return;
      }
      if (ids.refusesTyped(e)) setRefusedId(apiErrorText(e));
      else setFormError(failureNode(e, { what: "a channel could not be created" }));
    } finally {
      run.end(current);
    }
  };

  return (
    <FormDialog
      presence={presence}
      title={S.company.channels.createTitle}
      requestClose={requestClose}
      footer={
        <>
          <Button variant="outline" onClick={requestClose}>
            {S.common.cancel}
          </Button>
          <Button disabled={busy} onClick={() => void submit()}>
            {busy && <Spinner />}
            {busy ? S.company.channels.creating : S.common.create}
          </Button>
        </>
      }
    >
      <FieldGroup className="gap-4">
        <RestoredDraft restored={form.restored} />
        {/* The name is all it takes: the id is made from it, and stands folded away at the end. */}
        <TextField
          label={S.company.channels.nameField}
          value={name}
          glides
          error={submitted && nameMissing ? S.company.channels.nameRequired : undefined}
          autoFocus
          disabled={busy}
          onChange={(next) => form.patch({ name: next })}
        />
        <TextField
          label={S.company.channels.purpose}
          optional
          glides
          rows={2}
          value={purpose}
          info={S.company.channels.purposeHint}
          disabled={busy}
          onChange={(next) => form.patch({ purpose: next })}
        />
        <SemanticIdDetails
          projectId={projectId}
          kind="channel"
          label={S.company.channels.idField}
          hint={S.company.channels.idHint}
          value={channelId}
          made={ids.value}
          source={name}
          taken={taken}
          error={idError}
          disabled={busy}
          onChange={(next) => {
            form.patch({ channelId: next });
            setRefusedId(undefined);
          }}
        />
        {formError !== null && <ErrorLine message={formError} onRetry={() => void submit()} />}
      </FieldGroup>
    </FormDialog>
  );
}

interface ChannelTextDialogProps {
  open: boolean;
  title: string;
  label: string;
  /** What the field means, behind the "?" beside its label. */
  info?: string;
  initial: string;
  multiline?: boolean;
  required?: boolean;
  onClose: () => void;
  /** Writes the value; a rejection is shown inside the dialog and the field stays editable. */
  onSubmit: (value: string) => Promise<void>;
}

/**
 * One text field in a dialog: the channel's name (one line) or its purpose (a short
 * paragraph). The caller owns the request, so the same shell serves both edits.
 */
export function ChannelTextDialog({ open, ...props }: ChannelTextDialogProps) {
  // Mounted only while open (and through its exit): every opening starts from what is stored now.
  return (
    <DialogPresence when={open}>
      {(_, presence) => <ChannelTextForm {...props} presence={presence} />}
    </DialogPresence>
  );
}

function ChannelTextForm({
  presence,
  title,
  label,
  info,
  initial,
  multiline = false,
  required = false,
  onClose,
  onSubmit,
}: Omit<ChannelTextDialogProps, "open"> & { presence: Required<DialogPresenceProps> }) {
  const form = useFormDraft(initial, { normalize: (text) => text.trim() });
  const value = form.draft;
  const [formError, setFormError] = useState<ReactNode>(null);
  const [busy, setBusy] = useState(false);
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });
  const valid = !required || value.trim() !== "";
  // Checked on Save (the kit's Forms pattern); after the first press, as it changes.
  const [submitted, setSubmitted] = useState(false);
  const error = submitted && !valid ? S.company.channels.nameRequired : undefined;

  const submit = async () => {
    const next = value.trim();
    if (!form.dirty || busy) return;
    setSubmitted(true);
    if (!valid) {
      // The field marks itself invalid on this render; put the caret in it.
      focusFirstInvalid();
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      await onSubmit(next);
    } catch (e) {
      setFormError(failureNode(e, { what: "a channel's details could not be saved" }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormDialog
      presence={presence}
      title={title}
      requestClose={requestClose}
      footer={
        <>
          <Button variant="outline" onClick={requestClose} disabled={busy}>
            {S.common.cancel}
          </Button>
          <Button disabled={busy || !form.dirty} onClick={() => void submit()}>
            {busy && <Spinner />}
            {busy ? S.common.saving : S.common.save}
          </Button>
        </>
      }
    >
      <FieldGroup className="gap-4">
        <TextField
          label={label}
          glides
          info={info}
          rows={multiline ? 3 : undefined}
          required={required}
          value={value}
          error={error}
          autoFocus
          disabled={busy}
          onChange={(next) => form.setDraft(next)}
          onEnter={() => void submit()}
        />
        {formError !== null && <ErrorLine message={formError} onRetry={() => void submit()} />}
      </FieldGroup>
    </FormDialog>
  );
}

/**
 * "Join this channel?". Joining is not a destructive act but it is a standing one: from then
 * on this channel's @-mentions reach the reader, which is what the body says rather than
 * "are you sure".
 */
export function JoinChannelConfirm({
  open,
  busy,
  onClose,
  onConfirm,
}: {
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <ConfirmDialog
      open={open}
      title={S.company.channels.joinTitle}
      confirmLabel={S.company.channels.join}
      busy={busy}
      onClose={onClose}
      onConfirm={onConfirm}
    >
      {S.company.channels.joinConfirm}
    </ConfirmDialog>
  );
}
