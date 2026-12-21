/**
 * The account menu, shared by both anchors that open one: the pinned sidebar's footer row and
 * the collapsed rail's avatar. One component rather than a copy per anchor — the rows and the
 * sign-out confirmation behind the last of them must stay the same menu from either side, and a
 * second copy is how two menus drift apart.
 *
 * Only the trigger differs, so the trigger is the caller's: an element the kit's
 * `DropdownMenuTrigger` renders as (`render`), handed the menu's open state so it can mark itself
 * expanded and stand its tooltip down while the menu is up.
 *
 * The kit sidebar block's NavUser menu: a `DropdownMenuLabel` heading it with whose account it is
 * (avatar, nickname, and the id under it once a nickname stands in for it), then what the column
 * hands in — the Project rows the projects module contributes to the sidebar's `menu` place, and
 * in the pinned column the work-mode choice (the rail never switches modes) — then Downloads
 * while the download list has rows, then Sign out. Settings, archived chats and help are the
 * footer's own buttons beside the anchor, so the menu does not repeat them. It opens off the
 * sidebar's outer edge, aligned to the foot of its anchor, and below it on a phone, where the
 * sidebar is a sheet.
 */
import { Children, useState, type ReactElement, type ReactNode } from "react";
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
import { DownloadIcon, LogOutIcon } from "kubai-icons-react/line";

import { S } from "../../lib/strings";
import { useAuth } from "../../state/auth";
import { isDesktopShellWindow } from "../../lib/account-menu";
import { AccountAvatar } from "./account-avatar";
import { ControlIcon } from "./nav-icon";
import { showDownloads, useDownloadsListed } from "../../components/downloads/downloads-panel";

export function UserMenu({
  trigger,
  children,
  tooltip,
  groups,
}: {
  /**
   * The anchor's own element, which the menu's trigger renders as: the sidebar's footer row, the
   * rail's avatar button. Handed the open state, so it can draw itself pressed.
   */
  trigger: (state: { open: boolean }) => ReactElement;
  /** What the anchor shows. */
  children: ReactNode;
  /** The anchor's hint; it stands down while the menu is open, so it never covers the menu. */
  tooltip?: string;
  /**
   * The column's groups of rows between the account and the menu's own rows (the Project rows,
   * the work mode), each a `DropdownMenuGroup`, separated from one another.
   */
  groups?: ReactNode;
}) {
  const { isMobile } = useSidebar();
  const navigate = useNavigate();
  const { user, logout, sessionVia } = useAuth();
  const [open, setOpen] = useState(false);
  const [confirmingLogout, setConfirmingLogout] = useState(false);
  const downloadsListed = useDownloadsListed();
  const signOut = !isDesktopShellWindow({ sessionVia });
  const parts: ReactNode[] = Children.toArray(groups);
  if (downloadsListed) {
    // The way back to the download window after its close cross, there only while the list has
    // rows (the next download opens the window on its own).
    parts.push(
      <DropdownMenuGroup key="downloads">
        <DropdownMenuItem onClick={showDownloads}>
          <ControlIcon icon={DownloadIcon} />
          {S.downloads.menuEntry}
        </DropdownMenuItem>
      </DropdownMenuGroup>,
    );
  }
  // Hidden in the desktop shell's own window: the window IS the session — signing out would
  // strand the user on a login page whose password was never shown.
  if (signOut) {
    parts.push(
      <DropdownMenuGroup key="sign-out">
        <DropdownMenuItem variant="destructive" onClick={() => setConfirmingLogout(true)}>
          <ControlIcon icon={LogOutIcon} />
          {S.auth.logout}
        </DropdownMenuItem>
      </DropdownMenuGroup>,
    );
  }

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
          className="w-(--anchor-width) min-w-64"
        >
          {/* Whose account this is: a label, not a row, since nothing in it is actionable. The id
              shows under the nickname only when one is set, or the two lines would repeat. */}
          {user && (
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
          )}
          {parts.map((part, i) => (
            <MenuPart key={i} separated={user !== null || i > 0}>
              {part}
            </MenuPart>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {/* Signing out is confirmed first: a slip would end the session and land on the login
          page. Mounted outside the menu, so it outlives the menu that opened it. */}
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

/** One group of the menu, ruled off from what comes before it. */
function MenuPart({ separated, children }: { separated: boolean; children: ReactNode }) {
  return (
    <>
      {separated && <DropdownMenuSeparator />}
      {children}
    </>
  );
}
