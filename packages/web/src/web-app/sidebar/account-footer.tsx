/**
 * The column's foot: the signed-in account's row, its picture (all that shows while the sidebar is
 * folded), name and role, which opens the account menu (user-menu.tsx). Everything about the account and the app is behind that one
 * row — Settings, the archived chats, help and signing out — so nothing stands beside it. While
 * the software update has something to do or something moving, its button stands on a line of its
 * own above the row: it is the update's one prompt. Archived chats that wait for the person are in
 * no list, so the row counts them, and the menu's entry says it in words.
 */
import type { ReactNode } from "react";
import { SidebarFooter, SidebarMenuButton, StatusIcon } from "@prismshadow/penguin-kit";
import { ChevronsUpDownIcon } from "kubai-icons-react/line";

import { CornerDot, shownCount } from "../../components/ui/corner-mark";
import { S } from "../../lib/strings";
import { useAuth } from "../../state/auth";
import { useArchivedWaiting } from "../../state/sessions";
import { AccountAvatar } from "./account-avatar";
import { SIDEBAR_ROW, RowFill, useSidebarFolded } from "./fold-row";
import { ControlIcon } from "./nav-icon";
import { SidebarUpdate } from "./update-button";
import { UserMenu } from "./user-menu";

export function SidebarAccountFooter({
  note,
  marks,
}: {
  /** A note a plugin contributed for the account: named on the row's hint and name. */
  note: string | null;
  /** The account's contributed marks, after its role. */
  marks?: ReactNode;
}) {
  const { user } = useAuth();
  const folded = useSidebarFolded();
  const accountName = user?.displayName ?? user?.userId ?? "";
  const role = !user ? "" : user.isAdmin ? S.admin.roleAdmin : S.nav.roleMember;
  const waiting = useArchivedWaiting();
  const waits =
    waiting === 0 ? null : `${S.nav.archivedChats}: ${S.chat.start.waitingCount(waiting)}`;
  const say = (...parts: (string | null)[]) => parts.filter(Boolean).join(" · ");
  const hint = say(folded ? S.nav.account : null, note, waits);
  return (
    <SidebarFooter className="gap-1">
      <SidebarUpdate />
      <UserMenu
        trigger={({ open }) => (
          // The hint below says what the row does; no native title over it.
          <SidebarMenuButton
            size="compact"
            className={SIDEBAR_ROW}
            title=""
            isActive={open}
            aria-label={say(accountName, role, note, waits)}
          />
        )}
        {...(hint === "" ? {} : { tooltip: hint })}
      >
        <RowFill
          icon={
            <>
              <AccountAvatar user={user} />
              {waiting > 0 && (
                <span data-only="rail" className="absolute inset-0">
                  <CornerDot tone="attention" />
                </span>
              )}
            </>
          }
        >
          <span className="flex min-w-0 flex-1 items-baseline gap-1.5 text-start">
            <span className="min-w-0 truncate font-medium">{accountName}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{role}</span>
          </span>
          {waiting > 0 && (
            <span
              aria-hidden
              data-waiting-count
              className="flex shrink-0 items-center gap-1 text-xs font-medium text-warning tabular-nums"
            >
              <StatusIcon status="pending" className="size-3" />
              {shownCount(waiting)}
            </span>
          )}
          {marks}
          <ControlIcon
            icon={ChevronsUpDownIcon}
            box={14}
            style={{ color: "var(--muted-foreground)" }}
          />
        </RowFill>
      </UserMenu>
    </SidebarFooter>
  );
}
