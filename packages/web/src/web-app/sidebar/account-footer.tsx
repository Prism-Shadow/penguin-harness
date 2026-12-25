/**
 * The column's foot: the signed-in account's row and three quiet icon buttons after it.
 *
 * The row is the account's picture, name and role, and opens the account menu (user-menu.tsx). The
 * name has the room: the role stands only where it fits beside the whole name. The buttons are help
 * (a menu: the docs, the keyboard shortcuts, the release notes, About), the archived chats
 * (Settings › Chats › Archived) and Settings, one press away. The account menu has them only while
 * they are not on screen. Archived chats that wait for the person are in no list, so their
 * icon counts them. While the software update has something to do or something moving, its button
 * stands on a line of its own above the row: it is the update's one prompt.
 *
 * Folded, the picture (and the update's icon) stays where it is, and the three stand above it as
 * rows of the rail; the lists end above them (`--rail-foot` in window-chrome.css).
 *
 * Every icon is Kubai's line style in the text colour. Each names itself in a tooltip and its
 * accessible name, the words it does not show.
 */
import { memo, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
  SidebarFooter,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRailOnly,
  SidebarSplitRow,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useSidebar,
} from "@prismshadow/penguin-kit";
import {
  ArchiveIcon,
  BookOpenIcon,
  CircleHelpIcon,
  InfoIcon,
  KeyboardIcon,
  NewspaperIcon,
  SettingsIcon,
} from "kubai-icons-react/line";
import type { KubaiIconComponent } from "kubai-icons-react";

import { CornerCount, CornerDot } from "../../components/ui/corner-mark";
import { requestSettings } from "../../lib/settings-request";
import { marksFor, type BadgeEntry } from "../../lib/sidebar-modes";
import { S } from "../../lib/strings";
import { openAppInfo, useUpdateFlow } from "../../lib/use-update-flow";
import { useAuth } from "../../state/auth";
import { useArchivedWaiting } from "../../state/sessions";
import { archivedLabel } from "./deps";
import { AccountAvatar } from "./account-avatar";
import { useSidebarFolded } from "./fold-row";
import { ControlIcon } from "./nav-icon";
import { SidebarUpdate } from "./update-button";
import { DOCS_URL, UserMenu, useAccountAlone } from "./user-menu";

/**
 * One of the three: a quiet icon button beside the account's row, or (`rail`) a row of the folded
 * sidebar. `menu`: it is the trigger of the `DropdownMenu` around it.
 */
function FootButton({
  rail,
  label,
  icon,
  mark,
  onClick,
  menu = false,
}: {
  rail: boolean;
  label: string;
  icon: KubaiIconComponent;
  /** What its icon wears on its corner. */
  mark?: ReactNode;
  onClick?: () => void;
  menu?: boolean;
}) {
  const press = onClick ? { onClick } : {};
  const button = rail ? (
    <SidebarMenuButton
      icon={
        <>
          <ControlIcon icon={icon} />
          {mark}
        </>
      }
      size="compact"
      aria-label={label}
      {...press}
    />
  ) : (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      className="relative shrink-0 text-muted-foreground hover:text-foreground aria-expanded:text-foreground"
      {...press}
    />
  );
  return (
    <Tooltip>
      <TooltipTrigger render={menu ? <DropdownMenuTrigger render={button} /> : button}>
        {!rail && (
          <>
            <ControlIcon icon={icon} />
            {mark}
          </>
        )}
      </TooltipTrigger>
      <TooltipContent side={rail ? "right" : "top"}>{label}</TooltipContent>
    </Tooltip>
  );
}

/** Help: where to read more, the shortcuts, what changed, and what is running. */
function HelpMenu({ rail }: { rail: boolean }) {
  const { isMobile } = useSidebar();
  const { currentVersion } = useUpdateFlow();
  return (
    <DropdownMenu>
      <FootButton rail={rail} label={S.nav.help} icon={CircleHelpIcon} menu />
      <DropdownMenuContent side={isMobile ? "top" : "right"} align="end" className="min-w-56">
        <DropdownMenuGroup>
          <DropdownMenuItem render={<a href={DOCS_URL} target="_blank" rel="noreferrer" />}>
            <ControlIcon icon={BookOpenIcon} />
            {S.nav.docs}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => requestSettings({ section: "shortcuts" })}>
            <ControlIcon icon={KeyboardIcon} />
            {S.nav.shortcuts}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => openAppInfo("notes")}>
            <ControlIcon icon={NewspaperIcon} />
            {S.nav.releaseNotes}
          </DropdownMenuItem>
          {/* About: the version, the update flow and the credits (Settings › General). */}
          <DropdownMenuItem onClick={() => openAppInfo()}>
            <ControlIcon icon={InfoIcon} />
            <span className="min-w-0 flex-1">{S.appInfo.menuEntry}</span>
            {currentVersion !== null && (
              <DropdownMenuShortcut>{`v${currentVersion}`}</DropdownMenuShortcut>
            )}
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Help, the archived chats and Settings, in this order in both states. */
function footButtons(rail: boolean, waiting: number) {
  const mark = rail ? (
    <CornerDot row tone="attention" />
  ) : (
    // Clear of the update's row above it, and of the icon as far as Settings beside it allows.
    <CornerCount count={waiting} most={9} tone="attention" className="-end-1.5 -top-0.5" />
  );
  return [
    <HelpMenu key="help" rail={rail} />,
    <FootButton
      key="archived"
      rail={rail}
      label={archivedLabel(waiting)}
      icon={ArchiveIcon}
      mark={waiting > 0 && mark}
      onClick={() => requestSettings({ section: "archived" })}
    />,
    <FootButton
      key="settings"
      rail={rail}
      label={S.settings.title}
      icon={SettingsIcon}
      onClick={() => requestSettings()}
    />,
  ];
}

/**
 * Whether the three are on screen. Folded, a company's column in a low window has no room for them
 * (window-chrome.css takes them out), and the rail's part then has no height.
 */
function useIconsShown(folded: boolean) {
  const rail = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(true);
  useLayoutEffect(() => {
    if (rail.current === null || typeof ResizeObserver === "undefined") return;
    const sizes = new ResizeObserver(([entry]) => setRoom(entry!.contentRect.height > 0));
    sizes.observe(rail.current);
    return () => sizes.disconnect();
  }, []);
  return { rail, iconsShown: !folded || room };
}

/** `memo`: the column around it renders with every change of the conversations, which it never shows. */
export const SidebarAccountFooter = memo(function SidebarAccountFooter({
  note,
  badges = [],
}: {
  /** A note a plugin contributed for the account: named on the row's hint and name. */
  note: string | null;
  /** The contributed badges: the account's marks stand after its role. */
  badges?: readonly BadgeEntry[];
}) {
  const { user } = useAuth();
  const folded = useSidebarFolded();
  const accountName = user?.displayName ?? user?.userId ?? "";
  const role = !user ? "" : user.isAdmin ? S.admin.roleAdmin : S.nav.roleMember;
  const waiting = useArchivedWaiting();
  const say = (...parts: (string | null)[]) => parts.filter(Boolean).join(" · ");
  const { rail, iconsShown } = useIconsShown(folded);
  const alone = useAccountAlone(iconsShown);
  // Without a menu the row says where a press leads.
  const leads = alone ? S.nav.accountSettings : null;
  const hint = say(leads ?? (folded ? S.nav.account : null), note);
  return (
    <SidebarFooter className="relative gap-1">
      {/* On the way the buttons of the open foot are seen going there: these take the press at once. */}
      <SidebarRailOnly
        ref={rail}
        className="sidebar-foot-rail pointer-events-auto absolute start-2 bottom-[calc(100%-(--spacing(1.5)))] w-[calc(var(--sidebar-width-icon)-(--spacing(4)))]"
      >
        <SidebarMenu compact>
          {footButtons(true, waiting).map((button) => (
            <SidebarMenuItem key={button.key}>{button}</SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarRailOnly>
      <SidebarUpdate />
      <SidebarSplitRow
        className="[--sidebar-row-actions:--spacing(24)]"
        actions={footButtons(false, waiting)}
      >
        <UserMenu
          alone={alone}
          iconsShown={iconsShown}
          trigger={({ open }) => (
            // The hint below says what the row does; no native title over it.
            <SidebarMenuButton
              icon={<AccountAvatar user={user} />}
              size="compact"
              title=""
              isActive={open}
              aria-label={say(accountName, role, note, leads)}
            />
          )}
          {...(hint === "" ? {} : { tooltip: hint })}
        >
          {/* One line: a role that does not fit beside the whole name wraps under it, unseen. */}
          <span className="flex h-lh min-w-0 flex-1 flex-wrap items-baseline gap-x-1.5 overflow-clip text-start">
            <span className="max-w-full min-w-0 truncate font-medium">{accountName}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{role}</span>
          </span>
          {marksFor(badges, "account").map(({ id, Mark }) => (
            <Mark key={id} />
          ))}
        </UserMenu>
      </SidebarSplitRow>
    </SidebarFooter>
  );
});
