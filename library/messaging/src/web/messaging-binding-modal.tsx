/**
 * Messaging binding dialog (session-row "Messaging binding…"): a Dialog shell over the
 * shared channel-aware binding editor — the same hook + body the conversation's Messaging
 * dock panel renders, so the sidebar can manage bindings without opening the chat and
 * the two surfaces can never drift. This host contributes only the Dialog frame, the
 * footer's Close / Save placement, the FAQ folds' position at the body's end, and the choice
 * to close on a failed load (optionally telling the host first, so a host that opened the
 * dialog from a cached row can re-read that cache); every behavior (channel switching,
 * save/enable split, single-enabled gating, models-style secret clearing, status poll) lives
 * in the editor. There is no unbind action — removing a credential is the secret field's
 * clear checkbox. Closing (the footer's Close, Esc, the ×, the backdrop) with unsaved edits on
 * any channel's form asks to discard them first, through the app's one prompt; nothing closes it
 * while a save is in flight, and a failed load closes without asking. The dialog's edits are
 * registered under a scope of their own, apart from the conversation's dock panel, so neither
 * asks about the other's. For a conversation on a machine out of reach the editor reads nothing
 * and the dialog stays open on the machine's last answer, read-only, with Save disabled.
 */
import type { MessagingChannel } from "@prismshadow/penguin-library-messaging/vocabulary";
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@prismshadow/penguin-kit";
import { useGuardedClose, useUnsavedChanges } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";
import {
  MessagingBindingBody,
  MessagingBindingHelp,
  useMessagingBinding,
} from "./messaging-binding-editor";

/** The dialog's edits: what its close asks about. */
const MESSAGING_DIALOG_SCOPE = "messaging-dialog";

export function MessagingBindingModal({
  sessionId,
  onClose,
  onChanged,
  onLoadFailed,
}: {
  sessionId: string;
  onClose: () => void;
  /** Fired when the ENABLED channel changed (null = none); callers refresh their row/list indicator. */
  onChanged?: (sessionId: string, channel: MessagingChannel | null) => void;
  /**
   * The binding could not be read at all — the Session is gone, or the reader lost access to
   * it. The editor has already shown the reason as a toast and this dialog closes either way;
   * a host whose row came from its own cache uses this to re-read that cache.
   */
  onLoadFailed?: () => void;
}) {
  // The dialog polls for its whole lifetime (it unmounts on close).
  const b = useMessagingBinding(sessionId, {
    poll: true,
    ...(onChanged ? { onChanged } : {}),
    onLoadFailed: () => {
      onLoadFailed?.();
      onClose();
    },
  });
  useUnsavedChanges(b.unsavedAny, { scope: MESSAGING_DIALOG_SCOPE, discard: b.discard });
  const requestClose = useGuardedClose(onClose, MESSAGING_DIALOG_SCOPE, { locked: b.busy });

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      {/* The settings-dialog block: a fixed header, the form scrolling under it, and a fixed
          save row. */}
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 [--scroll-hint-gap:0px] [--scroll-hint-pad:0px] sm:max-w-xl">
        <DialogHeader className="border-b px-6 py-4">
          <DialogTitle>{S.messaging.dialogTitle}</DialogTitle>
        </DialogHeader>
        {/* A tab stop, so the keyboard reaches what is below the fold. */}
        <div
          role="region"
          aria-label={S.messaging.dialogTitle}
          tabIndex={0}
          className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-6 py-6 scroll-fade-y [--scroll-fade-size:--spacing(8)]"
        >
          <MessagingBindingBody b={b} />
          {/* The Save action lives in the footer; the collapsed FAQ trails the body. */}
          {b.form !== null && (
            <MessagingBindingHelp
              channel={b.form.channel}
              machineAlias={b.location?.alias ?? null}
            />
          )}
        </div>
        <DialogFooter className="m-0 shrink-0 rounded-none border-t px-6 py-3">
          <Button variant="outline" disabled={b.busy} onClick={requestClose}>
            {S.common.close}
          </Button>
          <Button
            id={b.saveButtonId}
            disabled={b.busy || !b.dirty || !b.access.live}
            onClick={() => void b.save()}
          >
            {b.busy ? S.common.saving : S.common.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
