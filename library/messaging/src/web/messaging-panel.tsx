/**
 * Messaging panel — the current conversation's messaging bindings as a dock tab, sitting
 * in the panel rail beside the subagents and Trace panels. It renders the SAME shared
 * channel-aware binding editor as the session-row dialog (hook + body, not a fork): the
 * channel selector switching between the two channels' forms (each independently
 * savable), then the connection controls — the enable/disable toggle (one enabled channel
 * per conversation) with the live status line, both probes, and the hint naming what gates
 * the switch — then the per-channel credential fields with the credential-source link at
 * the field corner and the models-style stored-secret row, and the collapsed FAQ folds
 * below the Save area. There is no unbind action — removing a credential is the secret
 * field's clear checkbox.
 *
 * Status polling is gated on `active` (the dock keeps hidden tabs mounted): a hidden tab
 * neither polls nor loses the form state it accumulated.
 *
 * For a conversation on a machine the panel opens on where its bot connects from; while that
 * machine is out of reach it shows the machine's last answer read-only under a notice — or the
 * notice alone when nothing was ever read here — rather than a skeleton that never resolves.
 *
 * Unsaved edits are registered with the shared guard under this conversation's own scope (apart
 * from the session-row dialog's), so every way of throwing them away asks first: the tab's ×,
 * the one gesture that unmounts this body, and a route change such as opening another
 * conversation. Hiding the dock takes nothing away and asks nothing.
 */
import { useEffect } from "react";
import { Button, Skeleton } from "@prismshadow/penguin-kit";
import { guardLeave, useUnsavedChanges } from "@prismshadow/penguin-ui";
import { S, setCloseGuard } from "@prismshadow/penguin-web/internal";
import { tabKey } from "@prismshadow/penguin-web/internal-hub";
import {
  MessagingBindingBody,
  MessagingBindingHelp,
  useMessagingBinding,
} from "./messaging-binding-editor";

export function MessagingPanel({ sessionId, active }: { sessionId: string; active: boolean }) {
  const b = useMessagingBinding(sessionId, { poll: active });
  const scope = `messaging-panel:${sessionId}`;
  useUnsavedChanges(b.unsavedAny, { scope, discard: b.discard });
  const dirty = b.unsavedAny;
  useEffect(() => {
    if (!dirty) return;
    const key = tabKey({ kind: "panel", panel: "messaging" });
    setCloseGuard(key, () => guardLeave(() => {}, scope));
    return () => setCloseGuard(key, null);
  }, [dirty, scope]);

  // The settings-dialog block's shape in a dock panel: the form scrolls, and Save sits in a
  // fixed row under it, so it is in reach however far down the form has been read.
  if (b.form === null) {
    return (
      <div className="h-full overflow-y-auto px-(--dock-gutter) py-4">
        {b.access.reason !== null ? (
          <MessagingBindingBody b={b} />
        ) : (
          <div className="flex flex-col gap-4">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        role="region"
        aria-label={S.messaging.dialogTitle}
        tabIndex={0}
        className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-(--dock-gutter) py-4 scroll-fade-y"
      >
        <MessagingBindingBody b={b} />
        {/* Below the form: the collapsed setup/what/troubleshooting help. */}
        <MessagingBindingHelp channel={b.form.channel} machineAlias={b.location?.alias ?? null} />
      </div>
      <div className="flex shrink-0 justify-end gap-2 border-t px-(--dock-gutter) py-3">
        <Button
          id={b.saveButtonId}
          disabled={b.busy || !b.dirty || !b.access.live}
          onClick={() => void b.save()}
        >
          {b.busy ? S.common.saving : S.common.save}
        </Button>
      </div>
    </div>
  );
}
