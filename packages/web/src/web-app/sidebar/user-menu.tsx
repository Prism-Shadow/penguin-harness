/**
 * The account menu, shared by both avatars that open one: the pinned sidebar's user row and
 * the collapsed rail's avatar. One component rather than a copy per anchor — the rows
 * (Settings, App info, sign out) and the dialog behind the first of them must stay the same
 * menu from either side, and a second copy is how two menus drift apart.
 *
 * Only the trigger differs, so the trigger is the caller's: an element the kit's
 * `DropdownMenuTrigger` renders as (`render`), handed the menu's open state so it can mark itself
 * expanded and stand its tooltip down while the menu is up.
 *
 * The settings row asks for the Settings dialog (lib/settings-request.ts) rather than mounting
 * it: the dialog is the settings module's layer, mounted once beside every page, so it outlives
 * the menu that closes as it opens it, and the collapsed rail it may swap with. While the
 * download list has rows, a Downloads row brings back the download window after it was closed.
 *
 * The kit sidebar block's NavUser menu: a `DropdownMenuLabel` heading it with whose account it is
 * (avatar, nickname, and the id under it once a nickname stands in for it; the rail's anchor is
 * nothing but an avatar, so without it the menu never says whose rows these are), then Settings
 * and App info, then Sign out. It opens off the sidebar's outer edge, aligned to the foot of its
 * anchor, and below it on a phone, where the sidebar is a sheet.
 */
import { useState, type ReactElement, type ReactNode } from "react";
import { useNavigate } from "react-router";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useSidebar,
} from "@prismshadow/penguin-kit";
import { DownloadIcon, LogOutIcon, SettingsIcon } from "lucide-react";

import { S } from "../../lib/strings";
import { useAuth } from "../../state/auth";
import { isDesktopShellWindow } from "../../lib/account-menu";
import { AppInfoRow } from "../../components/account/app-info-row";
import { openAppInfo } from "../../lib/use-update-flow";
import { requestSettings } from "../../lib/settings-request";
import { AccountAvatar } from "./account-avatar";
import { showDownloads, useDownloadsListed } from "../../components/downloads/downloads-panel";

export function UserMenu({
  trigger,
  children,
  tooltip,
}: {
  /**
   * The anchor's own element, which the menu's trigger renders as: the sidebar's full-width row,
   * the rail's avatar button. Handed the open state, so it can draw itself pressed.
   */
  trigger: (state: { open: boolean }) => ReactElement;
  /** What the anchor shows. */
  children: ReactNode;
  /** The anchor's hint; it stands down while the menu is open, so it never covers the menu. */
  tooltip?: string;
}) {
  const { isMobile } = useSidebar();
  const navigate = useNavigate();
  const { user, logout, sessionVia } = useAuth();
  const [open, setOpen] = useState(false);
  const [confirmingLogout, setConfirmingLogout] = useState(false);
  const downloadsListed = useDownloadsListed();

  return (
    <>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        {tooltip === undefined ? (
          <DropdownMenuTrigger render={trigger({ open })}>{children}</DropdownMenuTrigger>
        ) : (
          <Tooltip>
            <TooltipTrigger render={<DropdownMenuTrigger render={trigger({ open })} />}>
              {children}
            </TooltipTrigger>
            <TooltipContent side="right" hidden={open}>
              {tooltip}
            </TooltipContent>
          </Tooltip>
        )}
        <DropdownMenuContent
          side={isMobile ? "bottom" : "right"}
          align="end"
          sideOffset={4}
          className="w-(--anchor-width) min-w-56"
        >
          {/* Whose account this is: a label, not a row, since nothing in it is actionable. The id
              shows under the nickname only when one is set, or the two lines would repeat. */}
          {user && (
            <>
              <DropdownMenuGroup>
                <DropdownMenuLabel className="flex items-center gap-2 font-normal text-foreground">
                  <AccountAvatar user={user} size="default" />
                  <span className="grid min-w-0 flex-1 leading-tight">
                    <span className="truncate text-sm font-medium">
                      {user.displayName ?? user.userId}
                    </span>
                    {user.displayName !== undefined && (
                      <span className="truncate text-xs text-muted-foreground">{user.userId}</span>
                    )}
                  </span>
                </DropdownMenuLabel>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuGroup>
            {/* Everyone gets the Settings row: the dialog always has the personal pages, and the
                server-global ones inside it stay gated by the section registry. */}
            <DropdownMenuItem
              onClick={() => {
                // No page named: the dialog opens on the viewer's first.
                requestSettings();
              }}
            >
              <SettingsIcon />
              {S.settings.title}
            </DropdownMenuItem>
            {/* App info: version, links, release notes, licences, and the update flow — one row
                for both backends. It says nothing about a pending update: the update button
                beside the account is the one prompt. The dialog is mounted by the app layout, so
                it outlives this menu. */}
            <AppInfoRow onOpen={openAppInfo} />
            {/* The way back to the download window after its close cross, there only while the
                list has rows (the next download opens the window on its own). */}
            {downloadsListed && (
              <DropdownMenuItem onClick={showDownloads}>
                <DownloadIcon />
                {S.downloads.menuEntry}
              </DropdownMenuItem>
            )}
          </DropdownMenuGroup>
          {/* Hidden in the desktop shell's own window: the window IS the session — signing out
              would strand the user on a login page whose password was never shown. */}
          {!isDesktopShellWindow({ sessionVia }) && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={() => setConfirmingLogout(true)}>
                <LogOutIcon />
                {S.auth.logout}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {/* Signing out is confirmed first: the row sits in a menu of harmless entries, and a slip
          would end the session and land on the login page. Mounted outside the menu, so it
          outlives the menu that opened it. */}
      <AlertDialog open={confirmingLogout} onOpenChange={setConfirmingLogout}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{S.auth.logoutConfirmTitle}</AlertDialogTitle>
            <AlertDialogDescription>{S.auth.logoutConfirmBody}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{S.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setConfirmingLogout(false);
                void logout().then(() => navigate("/login"));
              }}
            >
              {S.auth.logout}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
