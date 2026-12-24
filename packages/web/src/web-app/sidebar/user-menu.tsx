/**
 * The account menu, which the sidebar's footer row opens. The trigger is the caller's: an element the kit's
 * `DropdownMenuTrigger` renders as (`render`), handed the menu's open state so it can mark itself
 * expanded and stand its tooltip down while the menu is up.
 *
 * Whose account it is (picture, nickname, and the id under it once a nickname stands in for it), a
 * row that opens the account's own settings; Downloads while the download list has rows; and Sign
 * out. Settings, the archived chats and help are the three icons beside the row, so they are not
 * said again here, except where the icons have no room (a company's folded column in a low window):
 * then the menu holds all that they do. With the account alone to offer, a press on the row opens
 * its settings at once. The menu opens over its row, and off the rail's outer edge while the
 * sidebar is folded.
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
  StatusIcon,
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
import { useArchivedWaiting } from "../../state/sessions";
import { isDesktopShellWindow } from "../../lib/account-menu";
import { AccountAvatar } from "./account-avatar";
import { useSidebarFolded } from "./fold-row";
import { ControlIcon } from "./nav-icon";
import { useShortcutLabel } from "../../lib/shortcuts/use-keymap";
import { showDownloads, useDownloadsListed } from "../../components/downloads/downloads-panel";

/** The product's documentation, opened in a new tab (in the desktop window, the browser). */
export const DOCS_URL = "https://penguin.ooo/docs";

/** Whether the three icons beside the account's row can be pressed: a low window hides the rail's. */
const footIconsShown = () =>
  [...document.querySelectorAll("[data-foot-icon]")].some(
    (icon) => icon.checkVisibility?.({ visibilityProperty: true }) ?? true,
  );

export function UserMenu({
  trigger,
  children,
  tooltip,
}: {
  /**
   * The anchor's own element, which the menu's trigger renders as. Handed the open state, so it can draw itself pressed.
   */
  trigger: (state: { open: boolean }) => ReactElement;
  /** What the anchor shows. */
  children: ReactNode;
  /** The anchor's hint; it stands down while the menu is open, so it never covers the menu. */
  tooltip?: string;
}) {
  const navigate = useNavigate();
  const folded = useSidebarFolded();
  const { user, logout, sessionVia } = useAuth();
  const [open, setOpen] = useState(false);
  const [confirmingLogout, setConfirmingLogout] = useState(false);
  const downloadsListed = useDownloadsListed();
  const settingsKeys = useShortcutLabel("settings.open");
  const { currentVersion } = useUpdateFlow();
  const waiting = useArchivedWaiting();
  const signOut = !isDesktopShellWindow({ sessionVia });
  /** Asked as the menu opens: it holds what the three icons do while they are not on screen. */
  const [forIcons, setForIcons] = useState(false);
  const accountAlone = () => !signOut && !downloadsListed && footIconsShown();
  return (
    <>
      <DropdownMenu
        open={open}
        onOpenChange={(next) => {
          if (next && accountAlone()) return;
          if (next) setForIcons(!footIconsShown());
          setOpen(next);
        }}
      >
        {/* The same elements with and without a hint: the row keeps its focus as the sidebar folds. */}
        <Tooltip>
          <TooltipTrigger
            render={
              <DropdownMenuTrigger
                render={trigger({ open })}
                onClick={() => {
                  if (accountAlone()) requestSettings({ section: "account" });
                }}
              />
            }
          >
            {children}
          </TooltipTrigger>
          <TooltipContent side="right" hidden={open || tooltip === undefined}>
            {tooltip}
          </TooltipContent>
        </Tooltip>
        <DropdownMenuContent
          {...(folded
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
          )}
          {forIcons && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuItem onClick={() => requestSettings()}>
                  <ControlIcon icon={SettingsIcon} />
                  <span className="min-w-0 flex-1">{S.settings.title}</span>
                  {settingsKeys !== null && (
                    <DropdownMenuShortcut>{settingsKeys}</DropdownMenuShortcut>
                  )}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => requestSettings({ section: "archived" })}>
                  <ControlIcon icon={ArchiveIcon} />
                  <span className="min-w-0 flex-1">{S.nav.archivedChats}</span>
                  {waiting > 0 && (
                    <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground tabular-nums">
                      <StatusIcon status="pending" className="size-3" />
                      {S.chat.start.waitingCount(waiting)}
                    </span>
                  )}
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
            </>
          )}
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
              {(forIcons || !downloadsListed) && <DropdownMenuSeparator />}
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
