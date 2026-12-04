/**
 * The account menu, shared by both avatars that open one: the pinned sidebar's user row and
 * the collapsed rail's avatar. One component rather than a copy per anchor — the rows
 * (Settings, App info, sign out) and the dialog behind the first of them must
 * stay the same menu from either side, and a second copy is how two menus drift apart.
 *
 * Only the trigger differs, so the trigger is the caller's: it is handed the menu's own open
 * state, which is what keeps "what opening means" here rather than in two places.
 *
 * The settings row asks for the Settings dialog (lib/settings-request.ts) rather than mounting
 * it: the dialog is the settings module's layer, mounted once beside every page, so it outlives
 * the menu that closes as it opens it, and the collapsed rail it may swap with.
 *
 * The panel heads itself with the account it belongs to — avatar, nickname, and the id under
 * it once a nickname stands in for it. Both anchors are avatars, and the rail's is nothing but
 * an avatar, so without the header the menu never says whose account its rows act on.
 */
import { useState, type ReactNode } from "react";

import { useNavigate } from "react-router";
import { UserAvatar } from "@prismshadow/penguin-ui";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuList,
  DropdownMenuTrigger,
  ICON_GAP,
  type DropdownPortal,
} from "@prismshadow/penguin-ui/primitives";

import { S } from "../../lib/strings";
import { useAuth } from "../../state/auth";
import { AppInfoRow } from "../../components/account/app-info-row";
import { openAppInfo } from "../../lib/use-update-flow";
import { requestSettings } from "../../lib/settings-request";

export function UserMenu({
  trigger,
  menuClass,
  portal,
  anchorRect,
  anchorOwner,
  className,
}: {
  /** The anchor's own look, wired to this menu's state: the sidebar's full-width row, the rail's avatar. */
  trigger: (state: { open: boolean; toggle: () => void }) => ReactNode;
  /** Panel size and, for an in-flow panel, its docking direction (see Dropdown). */
  menuClass?: string;
  /** Escape the anchor's clipping box by rendering the panel through a body portal. */
  portal?: DropdownPortal;
  /** Place the panel against this viewport box instead of the anchor's own — the rail hangs its menu off the rail's outer edge rather than over the rail. */
  anchorRect?: { top: number; bottom: number; left: number; right: number } | null;
  /** The element `anchorRect` was measured from, so only a scroll that moved it dismisses the panel. */
  anchorOwner?: () => HTMLElement | null;
  /** Extra classes for the anchor container (e.g. `mt-auto` in a flex column). */
  className?: string;
}) {
  const navigate = useNavigate();
  const { user, logout, desktopMode } = useAuth();
  const [open, setOpen] = useState(false);
  const [confirmingLogout, setConfirmingLogout] = useState(false);

  return (
    <>
      <DropdownMenu
        open={open}
        onOpenChange={setOpen}
        {...(className !== undefined ? { className } : {})}
        {...(anchorRect !== undefined ? { anchorRect } : {})}
        {...(anchorOwner !== undefined ? { anchorOwner } : {})}
      >
        <DropdownMenuTrigger>{trigger({ open, toggle: () => setOpen(!open) })}</DropdownMenuTrigger>
        <DropdownMenuContent
          bare
          {...(menuClass !== undefined ? { menuClass } : {})}
          {...(portal !== undefined ? { portal } : {})}
        >
          <div className="py-1">
            {/* Whose account this is. Not a row: nothing here is actionable, and the avatar plus
                the name is what makes the rows below unambiguous on the collapsed rail, where the
                anchor carries no text at all. The id shows under the nickname only when one is
                set — otherwise the two lines would repeat each other. */}
            {user && (
              <div
                className={`mb-1 flex items-center ${ICON_GAP.menu} border-b border-gray-100 px-3.5 pb-2.5 dark:border-gray-800`}
              >
                <UserAvatar
                  userId={user.userId}
                  {...(user.displayName !== undefined ? { displayName: user.displayName } : {})}
                  {...(user.avatar !== undefined ? { avatar: user.avatar } : {})}
                />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{user.displayName ?? user.userId}</p>
                  {user.displayName !== undefined && (
                    <p className="truncate text-xs text-gray-500 dark:text-gray-400">
                      {user.userId}
                    </p>
                  )}
                </div>
              </div>
            )}
            {/* Settings dialog: everyone gets the row — the dialog always has the
                personal pages, and the server-global ones inside it stay gated by the
                section registry rather than by this row. The preference rows that used to
                stack here live on its pages now. */}
            <DropdownMenuList>
              <DropdownMenuItem
                onSelect={() => {
                  setOpen(false);
                  // No page named: the dialog opens on the viewer's first.
                  requestSettings();
                }}
              >
                {S.settings.title}
              </DropdownMenuItem>
              {/* App info entry: version, links, release notes, licences, and the update flow for
                  the sessions that can update — directly under the settings entry rather than on
                  a page inside it. One row for both backends (the server release here, the
                  shell's own updater in the desktop window); while the update flow moves or
                  waits, its status line says where it stands. It opens the App info dialog,
                  where the flow is explained and acted on; the dialog is mounted by the app
                  layout, so it outlives this menu. Shown to every session, including one that
                  can update nothing (a browser signed into a desktop-mode server, see
                  updateModeFor): the version, the notes and the licences are everyone's. */}
              <AppInfoRow
                onOpen={() => {
                  setOpen(false);
                  openAppInfo();
                }}
              />
              {/* Hidden in desktop mode: the window IS the session — logging out would
                  strand the user on a login page whose password was never shown. */}
              {!desktopMode && (
                <DropdownMenuItem
                  danger
                  onSelect={() => {
                    setOpen(false);
                    setConfirmingLogout(true);
                  }}
                >
                  {S.auth.logout}
                </DropdownMenuItem>
              )}
            </DropdownMenuList>
          </div>
        </DropdownMenuContent>
      </DropdownMenu>
      {/* Signing out is confirmed first: the row sits in a menu of harmless entries, and a
          slip would end the session and land on the login page. Mounted outside the dropdown,
          so it outlives the menu that opened it. */}
      <AlertDialog open={confirmingLogout} onClose={() => setConfirmingLogout(false)}>
        <AlertDialogContent title={S.auth.logoutConfirmTitle}>
          <AlertDialogBody>
            <p className="text-sm text-gray-600 dark:text-gray-300">{S.auth.logoutConfirmBody}</p>
          </AlertDialogBody>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setConfirmingLogout(false)}>
              {S.common.cancel}
            </AlertDialogCancel>
            <AlertDialogAction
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
