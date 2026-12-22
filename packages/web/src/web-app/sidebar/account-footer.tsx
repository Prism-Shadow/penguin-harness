/**
 * The pinned column's foot, one row: the account and Project anchor (the avatar and the current
 * Project's name, the account's own name where there is no Project), which opens the account menu
 * (user-menu.tsx: the Projects, the work mode, sign out), then three quiet icon buttons: help (a
 * menu: the docs, the keyboard shortcuts, the release notes, About), the archived chats
 * (Settings › Chats › Archived; with a count while some of them wait for the person) and Settings. While the software update has something to do or
 * something moving, its button stands on a line of its own above the row: it is the update's one
 * prompt, and the row has no room left beside three icons.
 *
 * Every icon is Kubai's line style in the text colour (DESIGN.md §Iconography: the sidebar is one
 * set). Each icon button names itself in a tooltip and its accessible name, the words it does not
 * show.
 */
import type { ReactElement, ReactNode } from "react";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
  SidebarFooter,
  SidebarMenuButton,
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

import { CornerCount } from "../../components/ui/corner-mark";
import { S } from "../../lib/strings";
import { requestSettings } from "../../lib/settings-request";
import { openAppInfo, useUpdateFlow } from "../../lib/use-update-flow";
import { useArchivedWaiting } from "../../state/sessions";
import type { AccountLike } from "./account-avatar";
import { AccountAvatar } from "./account-avatar";
import { ControlIcon } from "./nav-icon";
import { SidebarUpdate } from "./update-button";
import { UserMenu } from "./user-menu";

/** The product's documentation, opened in a new tab (in the desktop window, the browser). */
export const DOCS_URL = "https://penguin.ooo/docs";

/**
 * A quiet icon button of the footer: a ghost icon of the small rung, named by its tooltip.
 * `menu`: it is the trigger of the `DropdownMenu` around it.
 */
function FooterButton({
  label,
  icon,
  onClick,
  menu = false,
  waiting = 0,
}: {
  label: string;
  icon: KubaiIconComponent;
  onClick?: () => void;
  menu?: boolean;
  /** How many things behind it wait for the person, which `label` says as well. */
  waiting?: number;
}) {
  const button = (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      className="relative shrink-0 text-muted-foreground hover:text-foreground aria-expanded:text-foreground"
      {...(onClick ? { onClick } : {})}
    />
  );
  return (
    <Tooltip>
      <TooltipTrigger render={menu ? <DropdownMenuTrigger render={button} /> : button}>
        <ControlIcon icon={icon} />
        {waiting > 0 && <CornerCount count={waiting} tone="attention" />}
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  );
}

/** What the archived chats' button says, and how many of them wait for the person. */
export function useArchivedChatsEntry(): { label: string; waiting: number } {
  const waiting = useArchivedWaiting();
  const name = S.nav.archivedChats;
  return {
    label: waiting === 0 ? name : `${name} · ${S.chat.start.waitingCount(waiting)}`,
    waiting,
  };
}

function ArchivedChatsButton() {
  return (
    <FooterButton
      {...useArchivedChatsEntry()}
      icon={ArchiveIcon}
      onClick={() => requestSettings({ section: "archived" })}
    />
  );
}

/**
 * Help: where to read more, the shortcuts, what changed, and what is running. `trigger` is the
 * anchor's element (the footer's icon button, the rail's row), rendered as the menu's trigger.
 */
export function HelpMenu({ trigger }: { trigger?: ReactElement }) {
  const { isMobile } = useSidebar();
  const { currentVersion } = useUpdateFlow();
  return (
    <DropdownMenu>
      {trigger === undefined ? (
        <FooterButton label={S.nav.help} icon={CircleHelpIcon} menu />
      ) : (
        <Tooltip>
          <TooltipTrigger render={<DropdownMenuTrigger render={trigger} />}>
            <ControlIcon icon={CircleHelpIcon} />
          </TooltipTrigger>
          <TooltipContent side="right">{S.nav.help}</TooltipContent>
        </Tooltip>
      )}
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
          {/* About: the version, the update flow and the credits (Settings › About). The running
              version sits muted on the right. */}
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

export function SidebarAccountFooter({
  user,
  label,
  accountName,
  note,
  marks,
  groups,
}: {
  user: AccountLike | null | undefined;
  /** What the anchor says: the current Project's name, else the account's. */
  label: string;
  /** The signed-in account's name, which the anchor's accessible name carries after the label. */
  accountName: string;
  /** A note a plugin contributed for the account: named on the anchor's hint and name. */
  note: string | null;
  /** The account's contributed marks, after the label. */
  marks?: ReactNode;
  /** The account menu's groups (user-menu.tsx). */
  groups?: ReactNode;
}) {
  const name = [label, label === accountName ? null : accountName, note]
    .filter((part) => part !== null && part !== "")
    .join(" · ");
  return (
    <SidebarFooter>
      <SidebarUpdate />
      <div className="flex min-w-0 items-center gap-1">
        <div className="min-w-0 flex-1">
          <UserMenu
            groups={groups}
            trigger={({ open }) => <SidebarMenuButton isActive={open} aria-label={name} />}
            {...(note !== null ? { tooltip: note } : {})}
          >
            <AccountAvatar user={user} />
            <span className="min-w-0 flex-1 truncate text-start">{label}</span>
            {marks}
          </UserMenu>
        </div>
        <HelpMenu />
        <ArchivedChatsButton />
        <FooterButton
          label={S.settings.title}
          icon={SettingsIcon}
          onClick={() => requestSettings()}
        />
      </div>
    </SidebarFooter>
  );
}
