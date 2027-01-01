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
 * the menu that closes as it opens it, and the collapsed rail it may swap with. While the
 * download list has rows, a Downloads row brings back the download window after it was closed.
 *
 * The panel heads itself with the account it belongs to — avatar, nickname, and the id under
 * it once a nickname stands in for it. Both anchors are avatars, and the rail's is nothing but
 * an avatar, so without the header the menu never says whose account its rows act on.
 */
import { useState, type ReactNode } from "react";

import { useNavigate } from "react-router";
import {
  ConfirmModal,
  Dropdown,
  ICON_GAP,
  Menu,
  MenuItem,
  UserAvatar,
  type DropdownPortal,
} from "@prismshadow/penguin-ui";

import { S } from "../../lib/strings";
import { useAuth } from "../../state/auth";
import { isDesktopShellWindow } from "../../lib/account-menu";
import { setBrowserFirstEnabled, useBrowserFirstEnabled } from "../../lib/browser-first";
import { AppInfoRow } from "../../components/account/app-info-row";
import { openAppInfo } from "../../lib/use-update-flow";
import { requestSettings } from "../../lib/settings-request";
import { showDownloads, useDownloadsListed } from "../../components/downloads/downloads-panel";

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
  const { user, logout, sessionVia } = useAuth();
  const [open, setOpen] = useState(false);
  const [confirmingLogout, setConfirmingLogout] = useState(false);
  const downloadsListed = useDownloadsListed();
  const browserFirst = useBrowserFirstEnabled();

  return (
    <>
      <Dropdown
        open={open}
        setOpen={setOpen}
        button={trigger({ open, toggle: () => setOpen(!open) })}
        {...(className !== undefined ? { className } : {})}
        {...(menuClass !== undefined ? { menuClass } : {})}
        {...(portal !== undefined ? { portal } : {})}
        {...(anchorRect !== undefined ? { anchorRect } : {})}
        {...(anchorOwner !== undefined ? { anchorOwner } : {})}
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
              <UserAvatar {...(user.avatar !== undefined ? { avatar: user.avatar } : {})} />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{user.displayName ?? user.userId}</p>
                {user.displayName !== undefined && (
                  <p className="truncate text-xs text-gray-500 dark:text-gray-400">{user.userId}</p>
                )}
              </div>
            </div>
          )}
          {/* Settings dialog: everyone gets the row — the dialog always has the
              personal pages, and the server-global ones inside it stay gated by the
              section registry rather than by this row. The preference rows that used to
              stack here live on its pages now. */}
          <Menu>
            <MenuItem
              label={S.settings.title}
              onSelect={() => {
                setOpen(false);
                // No page named: the dialog opens on the viewer's first.
                requestSettings();
              }}
            />
            {/* App info entry: version, links, release notes, licences, and the update flow —
                directly under the settings entry rather than on a page inside it. It says
                nothing about a pending update: the update button beside the account is the one
                prompt. It opens the App info dialog, where the flow is explained and a check
                can be asked for; the dialog is mounted by the app layout, so it outlives this
                menu. Shown to every session. */}
            <AppInfoRow
              onOpen={() => {
                setOpen(false);
                openAppInfo();
              }}
            />
            <MenuItem
              label="Browser-First"
              checked={browserFirst}
              onSelect={() => {
                setOpen(false);
                setBrowserFirstEnabled(!browserFirst);
              }}
            />
            {/* The way back to the download window after its close cross, there only while the
                list has rows (the next download opens the window on its own). */}
            {downloadsListed && (
              <MenuItem
                label={S.downloads.menuEntry}
                onSelect={() => {
                  setOpen(false);
                  showDownloads();
                }}
              />
            )}
            {/* Hidden in the desktop shell's own window: the window IS the session — logging
                out would strand the user on a login page whose password was never shown. */}
            {!isDesktopShellWindow({ sessionVia }) && (
              <MenuItem
                danger
                onSelect={() => {
                  setOpen(false);
                  setConfirmingLogout(true);
                }}
                label={S.auth.logout}
              />
            )}
          </Menu>
        </div>
      </Dropdown>
      {/* Signing out is confirmed first: the row sits in a menu of harmless entries, and a
          slip would end the session and land on the login page. Mounted outside the dropdown,
          so it outlives the menu that opened it. */}
      <ConfirmModal
        open={confirmingLogout}
        title={S.auth.logoutConfirmTitle}
        confirmLabel={S.auth.logout}
        cancelLabel={S.common.cancel}
        onClose={() => setConfirmingLogout(false)}
        onConfirm={() => {
          setConfirmingLogout(false);
          void logout().then(() => navigate("/login"));
        }}
      >
        <p className="text-sm text-gray-600 dark:text-gray-300">{S.auth.logoutConfirmBody}</p>
      </ConfirmModal>
    </>
  );
}
