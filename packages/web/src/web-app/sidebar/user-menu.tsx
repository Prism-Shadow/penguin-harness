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
 * The kit sidebar block's NavUser menu: whose account it is (picture, nickname, and the id under
 * it once a nickname stands in for it), a row that opens the account's own settings; then Settings
 * and the archived chats; help, the keyboard shortcuts, the release notes and About; Downloads
 * while the download list has rows; and Sign out. It opens over its row in the pinned column, off
 * the rail's outer edge from the rail.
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
  DropdownMenuShortcut,
  DropdownMenuTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import {
  ArchiveIcon,
  CircleHelpIcon,
  DownloadIcon,
  InfoIcon,
  KeyboardIcon,
  LogOutIcon,
  NewspaperIcon,
  SettingsIcon,
} from "kubai-icons-react/line";

import { S } from "../../lib/strings";
import { requestSettings } from "../../lib/settings-request";
import { openAppInfo, useUpdateFlow } from "../../lib/use-update-flow";
import { useAuth } from "../../state/auth";
import { isDesktopShellWindow } from "../../lib/account-menu";
import { AccountAvatar } from "./account-avatar";
import { ControlIcon } from "./nav-icon";
import { CommandKbd } from "../../components/ui/chord-kbd";
import { showDownloads, useDownloadsListed } from "../../components/downloads/downloads-panel";

/** The product's documentation, opened in a new tab (in the desktop window, the browser). */
const DOCS_URL = "https://penguin.ooo/docs";

export function UserMenu({
  trigger,
  children,
  tooltip,
  rail = false,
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
  /** The anchor is on the rail: the menu opens off its outer edge. */
  rail?: boolean;
}) {
  const navigate = useNavigate();
  const { user, logout, sessionVia } = useAuth();
  const [open, setOpen] = useState(false);
  const [confirmingLogout, setConfirmingLogout] = useState(false);
  const downloadsListed = useDownloadsListed();
  const { currentVersion } = useUpdateFlow();
  const signOut = !isDesktopShellWindow({ sessionVia });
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
          {...(rail
            ? { side: "right" as const, align: "end" as const }
            : { side: "top" as const, align: "start" as const })}
          sideOffset={4}
          // Closer to the window's edge than the kit's own margin: the menu lines up with its row.
          collisionPadding={4}
          className="w-(--anchor-width) min-w-64"
        >
          {/* Whose account this is, and the way to its settings. The id shows under the nickname
              only when one is set, or the two lines would repeat. */}
          {user && (
            <>
              <DropdownMenuGroup>
                <DropdownMenuItem onClick={() => requestSettings({ section: "account" })}>
                  <AccountAvatar user={user} size="default" />
                  <span className="grid min-w-0 flex-1 leading-tight">
                    <span className="truncate font-medium">{user.displayName ?? user.userId}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {user.displayName === undefined ? S.nav.account : user.userId}
                    </span>
                  </span>
                </DropdownMenuItem>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={() => requestSettings()}>
              <ControlIcon icon={SettingsIcon} />
              <span className="min-w-0 flex-1">{S.settings.title}</span>
              <CommandKbd id="settings.open" />
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => requestSettings({ section: "archived" })}>
              <ControlIcon icon={ArchiveIcon} />
              {S.nav.archivedChats}
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem render={<a href={DOCS_URL} target="_blank" rel="noreferrer" />}>
              <ControlIcon icon={CircleHelpIcon} />
              {S.nav.help}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => requestSettings({ section: "shortcuts" })}>
              <ControlIcon icon={KeyboardIcon} />
              {S.nav.shortcuts}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => openAppInfo("notes")}>
              <ControlIcon icon={NewspaperIcon} />
              {S.nav.releaseNotes}
            </DropdownMenuItem>
            {/* About: the version, the update flow and the credits (Settings › About). */}
            <DropdownMenuItem onClick={() => openAppInfo()}>
              <ControlIcon icon={InfoIcon} />
              <span className="min-w-0 flex-1">{S.appInfo.menuEntry}</span>
              {currentVersion !== null && (
                <DropdownMenuShortcut>{`v${currentVersion}`}</DropdownMenuShortcut>
              )}
            </DropdownMenuItem>
          </DropdownMenuGroup>
          {/* The way back to the download window after its close cross, there only while the list
              has rows (the next download opens the window on its own). */}
          {downloadsListed && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuItem onClick={showDownloads}>
                  <ControlIcon icon={DownloadIcon} />
                  {S.downloads.menuEntry}
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </>
          )}
          {/* Hidden in the desktop shell's own window: the window IS the session — signing out
              would strand the user on a login page whose password was never shown. */}
          {signOut && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuItem variant="destructive" onClick={() => setConfirmingLogout(true)}>
                  <ControlIcon icon={LogOutIcon} />
                  {S.auth.logout}
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </>
          )}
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
