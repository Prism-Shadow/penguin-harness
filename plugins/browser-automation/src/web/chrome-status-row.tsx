/**
 * The Chrome surface's menu row: how the user's Chrome stands, with the one thing to do about it.
 * Which browser the agents drive is chosen in Settings › Browser only; no menu offers it.
 *
 * The row is a kit `DropdownMenuGroup`: its label is a plug icon and a line saying how the user's
 * Chrome stands (connected and named, not connected, none paired, switched off by the admin), never
 * in red, and its one item is the action. Its action is the pairing dialog while none is paired, Settings ›
 * Browser once one is, and nothing while the admin's switch is off.
 */
import type { ReactNode } from "react";
import { PlugIcon, PlugZapIcon, UnplugIcon } from "lucide-react";
import type { BrowserBackendInfo } from "@prismshadow/penguin-server/api";
import { DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel } from "@prismshadow/penguin-kit";
import { S } from "./strings";

/** How the user's Chrome stands, as the row says it. */
export type ChromeStanding = "connected" | "disconnected" | "unpaired" | "disabled";

export function chromeStanding(info: BrowserBackendInfo): ChromeStanding {
  if (info.available) return "connected";
  if (info.reason === "extension_disabled") return "disabled";
  if (info.reason === "extension_not_paired" || info.extension === undefined) return "unpaired";
  return "disconnected";
}

/** The row's words. */
export function chromeStatusText(info: BrowserBackendInfo): string {
  switch (chromeStanding(info)) {
    case "connected":
      return S.builtinBrowser.chromeConnected(info.extension?.name ?? null);
    case "disabled":
      return S.builtinBrowser.chromeDisabled;
    case "unpaired":
      return S.builtinBrowser.chromeNotPaired;
    case "disconnected":
      return S.builtinBrowser.chromeNotConnected;
  }
}

/** The row as the menu draws it: the standing as the group's label, the action as its item. */
function ChromeRow({
  label,
  icon,
  trailing,
  onSelect,
}: {
  label: string;
  icon: ReactNode;
  trailing?: string;
  onSelect?: () => void;
}) {
  return (
    <DropdownMenuGroup data-testid="browser-chrome-status">
      <DropdownMenuLabel className="flex items-start gap-2 font-normal text-foreground">
        {icon}
        <span className="min-w-0 flex-1">{label}</span>
      </DropdownMenuLabel>
      {onSelect !== undefined && trailing !== undefined && (
        <DropdownMenuItem onClick={onSelect}>{trailing}</DropdownMenuItem>
      )}
    </DropdownMenuGroup>
  );
}

export function ChromeStatusRow({
  info,
  onConnect,
  onManage,
}: {
  info: BrowserBackendInfo;
  /** Opens the pairing dialog. */
  onConnect: () => void;
  /** Opens Settings › Browser. */
  onManage: () => void;
}) {
  const standing = chromeStanding(info);
  const action =
    standing === "unpaired"
      ? { label: S.builtinBrowser.connectChrome, run: onConnect }
      : standing === "connected" || standing === "disconnected"
        ? { label: S.builtinBrowser.manageChrome, run: onManage }
        : null;
  const Icon =
    standing === "connected" ? PlugZapIcon : standing === "disabled" ? UnplugIcon : PlugIcon;
  return (
    <ChromeRow
      label={chromeStatusText(info)}
      icon={<Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
      {...(action !== null ? { trailing: action.label, onSelect: action.run } : {})}
    />
  );
}
