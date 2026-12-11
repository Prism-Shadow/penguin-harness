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
 * the menu that closes as it opens it, and the collapsed rail it may swap with.
 *
 * The panel heads itself with the account it belongs to — avatar, nickname, and the id under
 * it once a nickname stands in for it. Both anchors are avatars, and the rail's is nothing but
 * an avatar, so without the header the menu never says whose account its rows act on.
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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { LogOutIcon, SettingsIcon } from "lucide-react";

import { S } from "../../lib/strings";
import { useAuth } from "../../state/auth";
import { AppInfoRow } from "../../components/account/app-info-row";
import { openAppInfo } from "../../lib/use-update-flow";
import { requestSettings } from "../../lib/settings-request";
import { AccountAvatar } from "./account-avatar";

export function UserMenu({
  trigger,
  children,
  tooltip,
  side = "top",
  align = "start",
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
  /** Where the panel opens: above the sidebar's row, or off the rail's outer edge. */
  side?: "top" | "right";
  align?: "start" | "end";
}) {
  const navigate = useNavigate();
  const { user, logout, desktopMode } = useAuth();
  const [open, setOpen] = useState(false);
  const [confirmingLogout, setConfirmingLogout] = useState(false);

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
        <DropdownMenuContent side={side} align={align} className="w-(--anchor-width) min-w-56">
          {/* Whose account this is. Not a row: nothing here is actionable, and the avatar plus
              the name is what makes the rows below unambiguous on the collapsed rail, where the
              anchor carries no text at all. The id shows under the nickname only when one is
              set — otherwise the two lines would repeat each other. */}
          {user && (
            <>
              <div className="flex items-center gap-2 px-2 py-1.5">
                <AccountAvatar user={user} size="default" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{user.displayName ?? user.userId}</p>
                  {user.displayName !== undefined && (
                    <p className="truncate text-xs text-muted-foreground">{user.userId}</p>
                  )}
                </div>
              </div>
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
                for both backends; while the flow moves or waits, its status line says where it
                stands. The dialog is mounted by the app layout, so it outlives this menu. */}
            <AppInfoRow onOpen={openAppInfo} />
          </DropdownMenuGroup>
          {/* Hidden in desktop mode: the window IS the session — signing out would strand the
              user on a login page whose password was never shown. */}
          {!desktopMode && (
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
