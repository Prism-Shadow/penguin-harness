/**
 * The models page's two catalog actions, both run by the server against the saved table
 * (`POST …/models/sync-presets`): "Add new models" (`add`) puts in the presets the table lacks
 * and touches nothing else; "Restore defaults" (`restore`) resets the model configuration to a
 * new Project's, keeping only the API keys, behind a danger confirmation.
 *
 * Both run only from their confirmation, each bound to its mode here through runPresetSync, so
 * which control sends which mode lives in one place: "Add new models" (the header button) opens a confirmation listing what would be added; "Restore defaults" opens a
 * danger one saying what it keeps and deletes. The controls hold no state of their own: the page
 * owns the busy flags and the table, and hands them in as a {@link PresetSyncHost}.
 */
import type * as React from "react";
import type { ModelsResponse, PresetSyncMode } from "@prismshadow/penguin-server/api";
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
  Item,
  ItemGroup,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  toast,
} from "@prismshadow/penguin-kit";
import { RefreshCwIcon } from "lucide-react";
import * as api from "@prismshadow/penguin-web/internal";
import { S, toastApiError } from "@prismshadow/penguin-web/internal";
import { type DialogPresenceProps } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
/** What a catalog action needs from the page. */
export interface PresetSyncHost {
  projectId: string;
  /** Takes in the table the server answered with, whole. */
  adopt: (res: ModelsResponse) => void;
  /** The page's busy flag, held for the length of the request. */
  setBusy: (busy: boolean) => void;
  /**
   * Re-probes the Models badge. It is gated on the SAVED table, so the dot goes down on the
   * server's answer rather than on the assumption that the write covered everything — and, after
   * a "no new presets" answer, a badge left raised by a stale probe goes too.
   */
  refreshTodos: () => void;
}

/**
 * Runs one catalog action and reports it in a toast: that defaults are restored, the added
 * count, or "nothing new". Resolves once the request settles, success or not, so a confirmation
 * can hold its busy state until then.
 */
export async function runPresetSync(host: PresetSyncHost, mode: PresetSyncMode): Promise<void> {
  host.setBusy(true);
  try {
    const res = await api.syncPresets(host.projectId, { mode });
    host.adopt(res);
    if (mode === "restore") toast.success(S.models.restoredDefaults);
    else if (res.added > 0) toast.success(S.models.presetsAdded(res.added));
    else toast.info(S.models.presetsNone);
  } catch (e) {
    toastApiError(e);
  } finally {
    host.setBusy(false);
    host.refreshTodos();
  }
}

/**
 * "Add 5 new models" in the page header: a quiet button, there only while new presets are waiting
 * (the caller's gate). It opens the add confirmation (`onOpen`) rather than writing.
 */
export function AddNewModelsButton({
  count,
  onOpen,
  disabled,
}: {
  count: number;
  onOpen: () => void;
  disabled: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="sm"
            variant="ghost"
            className="text-muted-foreground"
            onClick={onOpen}
            disabled={disabled}
          />
        }
      >
        <RefreshCwIcon />
        {S.models.syncCount(count)}
      </TooltipTrigger>
      <TooltipContent>{S.models.syncNewPresetsHint}</TooltipContent>
    </Tooltip>
  );
}

/**
 * One catalog action's confirmation, an AlertDialog: its title, what it does, and its two
 * buttons. Confirming runs the action, which holds the dialog (a spinner on the action, no way
 * out) until the request settles and then closes it.
 */
function PresetSyncConfirm({
  open = true,
  onOpenChangeComplete,
  title,
  description,
  confirmLabel,
  destructive,
  busy,
  onClose,
  onConfirm,
  onDismiss,
  children,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  destructive: boolean;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
  /** Puts what it is about aside; absent where that means nothing. */
  onDismiss?: (() => void) | undefined;
  children?: React.ReactNode;
} & DialogPresenceProps) {
  return (
    <AlertDialog
      open={open}
      onOpenChangeComplete={onOpenChangeComplete}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {children}
        <AlertDialogFooter>
          {onDismiss && (
            <Button variant="ghost" className="sm:me-auto" disabled={busy} onClick={onDismiss}>
              {S.todo.dismiss}
            </Button>
          )}
          <AlertDialogCancel disabled={busy}>{S.common.cancel}</AlertDialogCancel>
          <AlertDialogAction
            variant={destructive ? "destructive" : "default"}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy && <Spinner />}
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * The "Add new models" confirmation, opened from the header button:
 * what an add does and leaves alone, over the list of exactly the models it would add (`items`,
 * the refs the badge's delta named). Confirming runs the add and closes once the request settles.
 */
export function AddNewModelsConfirm({
  host,
  title,
  items,
  busy,
  setSyncing,
  onClose,
  onDismiss,
  ...presence
}: {
  host: PresetSyncHost;
  title: string;
  items: readonly string[];
  /** A catalog action is in flight: the confirm button spins and the dialog stays. */
  busy: boolean;
  setSyncing: (syncing: boolean) => void;
  onClose: () => void;
  /** Puts the badge down until there are others; absent once it is. */
  onDismiss?: (() => void) | undefined;
} & DialogPresenceProps) {
  return (
    <PresetSyncConfirm
      {...presence}
      onDismiss={onDismiss}
      title={title}
      description={S.models.syncNewPresetsHint}
      confirmLabel={S.models.syncNewPresets}
      destructive={false}
      busy={busy}
      onClose={onClose}
      onConfirm={() => {
        setSyncing(true);
        void runPresetSync(host, "add").finally(() => {
          setSyncing(false);
          onClose();
        });
      }}
    >
      <div className="flex min-h-0 flex-col gap-2">
        <p className="text-muted-foreground">{S.todo.willTouch}</p>
        <ItemGroup variant="outline" className="max-h-60">
          {items.map((ref) => (
            <Item key={ref} size="xs" className="font-mono text-xs wrap-anywhere">
              {ref}
            </Item>
          ))}
        </ItemGroup>
      </div>
    </PresetSyncConfirm>
  );
}

/**
 * The "Restore defaults" confirmation. It deletes whatever the built-in defaults do not have, so
 * the description says what is kept, what is deleted, and that it is final; confirming runs the
 * restore and closes once the request settles.
 */
export function RestoreDefaultsConfirm({
  host,
  busy,
  setSyncing,
  onClose,
  ...presence
}: {
  host: PresetSyncHost;
  /** A catalog action is in flight: the confirm button spins and the dialog stays. */
  busy: boolean;
  setSyncing: (syncing: boolean) => void;
  onClose: () => void;
} & DialogPresenceProps) {
  return (
    <PresetSyncConfirm
      {...presence}
      title={S.models.restoreDefaultsTitle}
      description={S.models.restoreDefaultsBody}
      confirmLabel={S.models.restoreDefaults}
      destructive
      busy={busy}
      onClose={onClose}
      onConfirm={() => {
        setSyncing(true);
        void runPresetSync(host, "restore").finally(() => {
          setSyncing(false);
          onClose();
        });
      }}
    />
  );
}
