/**
 * The connection of a provider that signs in and has a key: "Connected", with a menu to sync its
 * models, sign in again or disconnect. Disconnect clears the provider's key.
 */
import type * as React from "react";
import { ChevronDownIcon, CircleCheckIcon } from "lucide-react";
import type { ModelsResponse } from "@prismshadow/penguin-server/api";
import type { ModelProviderInfo } from "../../model-catalog/index";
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Spinner,
  toast,
} from "@prismshadow/penguin-kit";
import * as api from "@prismshadow/penguin-web/internal";
import { S, toastApiError, MENU_KEY } from "@prismshadow/penguin-web/internal";
import { connectedMenuItems } from "./group-header";
import type { ConnectedMenuItem } from "./group-header";
import { type DialogPresenceProps } from "@prismshadow/penguin-library-workspace/web/dialog-presence";

/** What a menu row runs; the page supplies each. */
export interface ConnectionActions {
  /** Starts the group's connect flow again. */
  onConnect: () => void;
  /** Penguin Go's platform sync. */
  onSyncModels: () => void;
  /** Opens the Disconnect confirmation. */
  onDisconnect: () => void;
}

const KEY: Record<ConnectedMenuItem, string> = {
  syncModels: MENU_KEY.sync,
  reconnect: MENU_KEY.reload,
  disconnect: MENU_KEY.remove,
};

/** The Connected menu's rows, in connectedMenuItems' order; Disconnect the destructive one. */
export function ConnectionMenu({
  provider,
  onSelect,
}: {
  provider: ModelProviderInfo;
  onSelect: (item: ConnectedMenuItem) => void;
}) {
  const label: Record<ConnectedMenuItem, string> = {
    syncModels: S.models.syncModels,
    reconnect: S.models.reconnect,
    disconnect: S.models.disconnect,
  };
  return (
    <DropdownMenuContent align="end" className="w-44">
      {connectedMenuItems(provider).map((item) => (
        <DropdownMenuItem
          key={item}
          variant={item === "disconnect" ? "destructive" : "default"}
          hotkey={KEY[item]}
          onClick={() => onSelect(item)}
        >
          {label[item]}
        </DropdownMenuItem>
      ))}
    </DropdownMenuContent>
  );
}

/** "Connected", and what can be done about it. */
export function GroupConnection({
  provider,
  busy,
  actions,
}: {
  provider: ModelProviderInfo;
  /** The page is writing: the control waits. */
  busy: boolean;
  actions: ConnectionActions;
}) {
  const run: Record<ConnectedMenuItem, () => void> = {
    syncModels: actions.onSyncModels,
    reconnect: actions.onConnect,
    disconnect: actions.onDisconnect,
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            aria-label={`${S.models.connectedStatus} ${provider.label}`}
            disabled={busy}
          />
        }
      >
        <CircleCheckIcon aria-hidden className="text-success" />
        {S.models.connectedStatus}
        <ChevronDownIcon data-icon="inline-end" />
      </DropdownMenuTrigger>
      <ConnectionMenu provider={provider} onSelect={(item) => run[item]()} />
    </DropdownMenu>
  );
}

/** One question before an action on a provider; stays while the action runs. */
export function GroupConfirm({
  open = true,
  onOpenChangeComplete,
  title,
  confirmLabel,
  destructive = false,
  busy = false,
  onClose,
  onConfirm,
  children,
}: {
  title: string;
  confirmLabel: string;
  destructive?: boolean;
  busy?: boolean;
  onClose: () => void;
  onConfirm: () => void;
  /** The body: what the action does, in a sentence. */
  children: React.ReactNode;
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
          <AlertDialogDescription>{children}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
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

/** What Disconnect needs from the page: the Project, the table setter and the busy flag. */
export interface DisconnectHost {
  projectId: string;
  /** Takes in the table the server answered with, whole. */
  adopt: (res: ModelsResponse) => void;
  setBusy: (busy: boolean) => void;
}

/** Models with a key of their own keep it. */
export async function disconnectGroup(
  host: DisconnectHost,
  provider: ModelProviderInfo,
): Promise<void> {
  host.setBusy(true);
  try {
    const res = await api.putProviderConnection(host.projectId, provider.id, {
      clearApiKey: true,
    });
    host.adopt(res);
    toast.success(S.models.disconnected(provider.label));
  } catch (e) {
    toastApiError(e);
  } finally {
    host.setBusy(false);
  }
}

/** Deletes the key that every model without its own uses. */
export function DisconnectConfirm({
  host,
  provider,
  busy,
  onClose,
  ...presence
}: {
  host: DisconnectHost;
  provider: ModelProviderInfo;
  busy: boolean;
  onClose: () => void;
} & DialogPresenceProps) {
  return (
    <GroupConfirm
      {...presence}
      title={S.models.disconnect}
      confirmLabel={S.models.disconnect}
      destructive
      busy={busy}
      onClose={onClose}
      onConfirm={() => {
        void disconnectGroup(host, provider).finally(onClose);
      }}
    >
      {S.models.disconnectConfirm(provider.label)}
    </GroupConfirm>
  );
}
