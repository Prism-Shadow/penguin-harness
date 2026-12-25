/**
 * The dialogs a channel needs: creating one (its name, then the purpose; the id is made from the
 * name on Create and stands folded for whoever wants their own) from the channel list's header, and
 * the two one-field edits its header menu opens — rename and purpose. Failures stay inside the
 * dialog: a rejected id opens the fold and lands under its field, anything else in a strip above
 * the footer, so the fields never sit disabled behind a toast that has already gone. Closing a
 * dialog with what was typed asks first, and nothing closes one while its write is in flight.
 *
 * Plus the join prompt, which both entry points into joining raise — the channel view's
 * "you are not a member" notice and the sidebar row's own Join — so the two cannot ask
 * different questions.
 */
import { createContext, useContext, useId, useRef, useState, type ReactNode } from "react";
import {
  DialogPresence,
  type DialogPresenceProps,
} from "@prismshadow/penguin-library-workspace/web/dialog-presence";

import type { OrgChannelItem } from "@prismshadow/penguin-library-organization/types";
import {
  AlertDialog,
  AlertDialogAction,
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
  FieldError,
  FieldGroup,
  FieldLabel,
  Fold,
  FoldContent,
  FoldTrigger,
  Input,
  Spinner,
  Textarea,
} from "@prismshadow/penguin-kit";
import { discardUnsaved, useFormDraft, useGuardedClose } from "@prismshadow/penguin-ui";
import {
  api,
  ApiError,
  S,
  apiErrorText,
  failureNode,
  focusFirstInvalid,
} from "@prismshadow/penguin-web/internal";

import { SemanticIdField } from "@prismshadow/penguin-web/features/semantic-id";

import { channelIdProblem, type ChannelIdProblem } from "./channel-list";

import { ErrorLine } from "./shared";

/**
 * One text field of a channel dialog: its label with the "?" that says what it means, and the
 * box beneath — one line, or a short paragraph.
 */
function TextField({
  label,
  info,
  value,
  onChange,
  multiline = false,
  rows = 2,
  required = false,
  autoFocus = false,
  disabled = false,
  optional = false,
  error,
  onEnter,
}: {
  label: string;
  info?: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  rows?: number;
  required?: boolean;
  autoFocus?: boolean;
  disabled?: boolean;
  /** Says "(optional)" after the label (the kit's Forms pattern). */
  optional?: boolean;
  /** What is wrong with the value, under the field. */
  error?: string | undefined;
  onEnter?: () => void;
}) {
  const id = useId();
  const under = `${id}-error`;
  const common = {
    id,
    value,
    autoFocus,
    disabled,
    required,
    autoComplete: "off",
    "data-1p-ignore": true,
    "aria-invalid": error !== undefined || undefined,
    ...(error !== undefined ? { "aria-describedby": under } : {}),
  } as const;
  return (
    <Field data-invalid={error !== undefined || undefined}>
      <FieldLabel htmlFor={id} info={info} optional={optional}>
        {label}
      </FieldLabel>
      {multiline ? (
        <Textarea {...common} rows={rows} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <Input
          {...common}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && onEnter !== undefined) {
              e.preventDefault();
              onEnter();
            }
          }}
        />
      )}
      <FieldError id={under}>{error}</FieldError>
    </Field>
  );
}

/**
 * The open state of the dialog a form is mounted in (DialogPresence): the form stays mounted
 * through the dialog's exit, which this hands to the kit Dialog's root.
 */
const FormPresence = createContext<Required<DialogPresenceProps> | null>(null);

/** Mounts `form` while `open` and through its exit, so every opening starts afresh. */
function Presence({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <DialogPresence when={open}>
      {(_, presence) => <FormPresence.Provider value={presence}>{children}</FormPresence.Provider>}
    </DialogPresence>
  );
}

/** A form dialog's frame: the kit Dialog, closed only through the guarded close. */
function FormDialog({
  title,
  requestClose,
  footer,
  children,
}: {
  title: string;
  requestClose: () => void;
  footer: ReactNode;
  children: ReactNode;
}) {
  const presence = useContext(FormPresence);
  return (
    <Dialog
      open={presence?.open ?? true}
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
      {...(presence ? { onOpenChangeComplete: presence.onOpenChangeComplete } : {})}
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

/** The error codes that are about the id the user typed; every other failure is the form's. */
const ID_ERROR_CODES = new Set(["channel_exists", "bad_request"]);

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
  onCreated: (channel: OrgChannelItem) => void;
}

export function NewChannelDialog({ open, ...props }: NewChannelDialogProps) {
  // No draft is kept: the form is mounted only while the dialog is open (and through its exit),
  // so it starts empty.
  return (
    <Presence open={open}>
      <NewChannelForm {...props} />
    </Presence>
  );
}

function NewChannelForm({
  projectId,
  orgId,
  taken,
  onClose,
  onCreated,
}: Omit<NewChannelDialogProps, "open">) {
  const form = useFormDraft({ channelId: "", name: "", purpose: "" });
  const { channelId, name, purpose } = form.draft;
  /** What the server refused about the id; cleared by the next edit of it. */
  const [refusedId, setRefusedId] = useState<string | undefined>(undefined);
  const [formError, setFormError] = useState<ReactNode>(null);
  const [busy, setBusy] = useState(false);
  /** The channel itself is being made. The wait for its id before that can still be given up. */
  const [making, setMaking] = useState(false);
  /** The press of Create that still counts: closing gives up the one that waits for its id. */
  const press = useRef(0);
  const guardedClose = useGuardedClose(onClose, form.scope, { locked: making });
  const requestClose = () => {
    if (busy && !making) {
      press.current += 1;
      setBusy(false);
    }
    guardedClose();
  };
  const id = channelId.trim();
  const problem = channelIdProblem(id, taken);
  // Checked on Create (the kit's Forms pattern); after the first press, as the fields change.
  const [submitted, setSubmitted] = useState(false);
  const nameError = submitted && name.trim() === "" ? S.company.channels.nameRequired : undefined;
  const idError = refusedId ?? (submitted && problem !== null ? idProblemText(problem) : undefined);
  const [idShown, setIdShown] = useState(false);

  const submit = async () => {
    if (busy) return;
    setSubmitted(true);
    if (name.trim() === "" || problem !== null) {
      if (problem !== null) setIdShown(true);
      // The field marks itself invalid on this render; put the caret in it.
      focusFirstInvalid();
      return;
    }
    setBusy(true);
    setFormError(null);
    const mine = ++press.current;
    let made = id;
    try {
      if (made === "") {
        const asked = { name: name.trim(), kind: "channel" as const, taken: [...taken] };
        made = (await api.suggestSemanticId(projectId, asked)).id;
        if (mine !== press.current) return;
      }
      setMaking(true);
      const created = await api.createOrgChannel(projectId, orgId, {
        channelId: made,
        name: name.trim(),
        ...(purpose.trim() !== "" ? { purpose: purpose.trim() } : {}),
      });
      // Saved: forget the form now, not at unmount. The sidebar opens the new channel next, and the
      // leave guard would hold that over a form with nothing left unsaved.
      discardUnsaved(form.scope);
      onCreated(created);
    } catch (e) {
      if (mine !== press.current) return;
      if (e instanceof ApiError && ID_ERROR_CODES.has(e.code)) {
        // The id made here is written in, so the sentence under the field speaks of something.
        form.patch({ channelId: made });
        setIdShown(true);
        setRefusedId(apiErrorText(e));
      } else setFormError(failureNode(e, { what: "a channel could not be created" }));
    } finally {
      if (mine === press.current) {
        setBusy(false);
        setMaking(false);
      }
    }
  };

  return (
    <FormDialog
      title={S.company.channels.createTitle}
      requestClose={requestClose}
      footer={
        <>
          <Button variant="outline" onClick={requestClose} disabled={making}>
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
        <TextField
          label={S.company.channels.nameField}
          required
          value={name}
          error={nameError}
          autoFocus
          disabled={busy}
          onChange={(next) => form.patch({ name: next })}
        />
        <TextField
          label={S.company.channels.purpose}
          optional
          multiline
          value={purpose}
          info={S.company.channels.purposeHint}
          disabled={busy}
          onChange={(next) => form.patch({ purpose: next })}
        />
        <Fold open={idShown} onOpenChange={setIdShown}>
          <FoldTrigger>{S.company.channels.ownId}</FoldTrigger>
          <FoldContent className="pt-2">
            <SemanticIdField
              projectId={projectId}
              kind="channel"
              label={S.company.channels.idField}
              hint={S.company.channels.idHint}
              value={channelId}
              source={name}
              taken={taken}
              error={idError}
              disabled={busy}
              onChange={(next) => {
                form.patch({ channelId: next });
                setRefusedId(undefined);
              }}
            />
          </FoldContent>
        </Fold>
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
    <Presence open={open}>
      <ChannelTextForm {...props} />
    </Presence>
  );
}

function ChannelTextForm({
  title,
  label,
  info,
  initial,
  multiline = false,
  required = false,
  onClose,
  onSubmit,
}: Omit<ChannelTextDialogProps, "open">) {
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
          {...(info !== undefined ? { info } : {})}
          multiline={multiline}
          rows={3}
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
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{S.company.channels.joinTitle}</AlertDialogTitle>
          <AlertDialogDescription>{S.company.channels.joinConfirm}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{S.common.cancel}</AlertDialogCancel>
          <AlertDialogAction disabled={busy} onClick={onConfirm}>
            {busy && <Spinner />}
            {S.company.channels.join}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
