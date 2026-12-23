/**
 * A group's connection in its header (groups whose key comes from an authorization flow:
 * TokenDance, Penguin Go, ModelScope), as one control:
 *
 * - not connected, for the owner: one ghost button — a dashed circle and "Not connected" — that
 *   starts the group's connect flow, so the status is also the way to change it (its tooltip
 *   says so);
 * - connected, for the owner: one ghost menu trigger — a check in the success hue, "Connected"
 *   and a chevron — opening a kit `DropdownMenu` with Sync models (Penguin Go only: it reads the
 *   platform's catalog with the group key), Reconnect (the group's flow again, for a fresh key or
 *   another account) and Disconnect, the destructive row;
 * - for a member, either way: the status as an icon and a word, with nothing to press.
 *
 * "Connected" is the group holding a key of its own, however it got there (group-header.ts).
 * Disconnect clears that key (`PUT …/models/providers/:id { clearApiKey: true }`) behind a kit
 * `AlertDialog`, and the table the server answers with is adopted, so the status turns back to
 * "Not connected" without a reload.
 */
import { useRef } from "react";
import type * as React from "react";
import { ChevronDownIcon, CircleCheckIcon, CircleDashedIcon } from "lucide-react";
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
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { toastSuccess } from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import { S, toastApiError, MENU_KEY } from "@prismshadow/penguin-web/internal";
import { connectedMenuItems } from "./group-header";
import type { ConnectedMenuItem } from "./group-header";
import { useSwapFade } from "@prismshadow/penguin-library-workspace/web/motion";
import { type DialogPresenceProps } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
/** What a menu row runs; the page supplies each. */
export interface ConnectionActions {
  /** Starts the group's connect flow (the Not connected button, and Reconnect from the menu). */
  onConnect: () => void;
  /** Penguin Go's platform sync. */
  onSyncModels: () => void;
  /** Opens the Disconnect confirmation. */
  onDisconnect: () => void;
}

/**
 * The status as an icon and a word. Where a chevron or plain text carries the state, the word
 * gives way on a narrow group header (it stays for assistive technology); the Not connected
 * button keeps it at every width (`keepWords`): an icon alone does not read as something to press.
 */
function Status({ connected, keepWords = false }: { connected: boolean; keepWords?: boolean }) {
  return (
    <>
      {connected ? (
        <CircleCheckIcon aria-hidden className="text-success" />
      ) : (
        <CircleDashedIcon aria-hidden />
      )}
      <span className={keepWords ? undefined : "@max-xl/provider:sr-only"}>
        {connected ? S.models.connectedStatus : S.models.notConnectedStatus}
      </span>
    </>
  );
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

/**
 * The owner's control while the group holds no key: the status itself, as a ghost button that
 * starts the group's connect flow. Its name starts with the words it shows, then says what
 * pressing does; the tooltip GroupConnection puts on it says the latter.
 */
export function NotConnectedButton({
  provider,
  busy,
  onConnect,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "onClick"> & {
  provider: ModelProviderInfo;
  busy: boolean;
  onConnect: () => void;
}) {
  return (
    <Button
      {...props}
      variant="ghost"
      size="sm"
      aria-label={`${S.models.notConnectedStatus} · ${S.models.oauthKey} ${provider.label}`}
      disabled={busy}
      onClick={onConnect}
      className="text-muted-foreground"
    >
      <Status connected={false} keepWords />
    </Button>
  );
}

interface GroupConnectionProps {
  provider: ModelProviderInfo;
  /** The group holds a key of its own (groupKeyStored). */
  connected: boolean;
  isOwner: boolean;
  /** The page is writing: the controls wait. */
  busy: boolean;
  actions: ConnectionActions;
}

/** Connecting or disconnecting swaps the control: the next one fades in where the last stood. */
export function GroupConnection(props: GroupConnectionProps) {
  const box = useRef<HTMLSpanElement>(null);
  useSwapFade(box, props.connected);
  return (
    <span ref={box} className="inline-flex shrink-0">
      <ConnectionControl {...props} />
    </span>
  );
}

function ConnectionControl({ provider, connected, isOwner, busy, actions }: GroupConnectionProps) {
  // A member reads the state; only the owner can act on it.
  if (!isOwner) {
    return (
      <span className="text-muted-foreground flex shrink-0 items-center gap-1.5 text-sm [&_svg]:size-4">
        <Status connected={connected} keepWords />
      </span>
    );
  }

  if (!connected) {
    return (
      <Tooltip>
        <TooltipTrigger
          render={(props) => (
            <NotConnectedButton
              {...props}
              provider={provider}
              busy={busy}
              onConnect={actions.onConnect}
            />
          )}
        />
        <TooltipContent>{`${S.models.oauthKey} ${provider.label}`}</TooltipContent>
      </Tooltip>
    );
  }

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
        <Status connected />
        <ChevronDownIcon data-icon="inline-end" />
      </DropdownMenuTrigger>
      <ConnectionMenu provider={provider} onSelect={(item) => run[item]()} />
    </DropdownMenu>
  );
}

/**
 * One question before a group-wide action, as a kit `AlertDialog`: the title, the body as its
 * description, Cancel and the action (`destructive` for one that deletes). Open while mounted;
 * Esc, Cancel and the backdrop close it unless the action is running (`busy`), which also spins
 * the action. The models page asks its group questions through it too: the speed test and
 * Delete group.
 */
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

/**
 * Clears the group key and adopts the table the server answers with, which carries the group
 * without its key — so the header reads "Not connected" from that answer, not from a guess.
 * Models with a key of their own keep it; the server clears nothing else. Reports in a toast.
 */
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
    toastSuccess(S.models.disconnected(provider.label));
  } catch (e) {
    toastApiError(e);
  } finally {
    host.setBusy(false);
  }
}

/**
 * The Disconnect confirmation, destructive: it deletes the group key, which every model without
 * one of its own uses. Confirming runs the clear and closes once the request settles.
 */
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
