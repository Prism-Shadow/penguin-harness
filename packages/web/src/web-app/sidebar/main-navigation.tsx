import type { MouseEvent as ReactMouseEvent } from "react";
import { Link } from "react-router";
import { ChevronsUpDownIcon } from "kubai-icons-react/line";
import {
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { marksFor } from "../../lib/sidebar-modes";
import { S } from "../../lib/strings";
import { navChildKeysFor, navKeysFor } from "../../lib/nav-pages";

import { APP_CENTER_PATH } from "../../lib/app-center-path";
import { isPlainClick } from "../../lib/shortcuts/plain-click";
import { pageTitle } from "../index";
import { UserMenu } from "./user-menu";
import { isCurrentPath } from "./router-link";
import { AccountAvatar, UpdateDot } from "./account-avatar";
import { ControlIcon, DestinationIcon } from "./nav-icon";
import { SidebarUpdate } from "./update-button";
import type { MainSidebarState } from "@prismshadow/penguin-library-session/web";

/** One page entry as the nav draws it, in either mode. */
interface NavEntryView {
  key: string;
  /** Where the row leads — null for a row with nowhere to lead, which renders disabled. */
  to: string | null;
  label: string;
  /** The page's icon, a registry name the sidebar draws in Kubai (nav-icon.tsx). */
  icon: string | undefined;
  /**
   * The rows this entry carries below it (a page's `parent`), drawn indented under it. The
   * collapsed rail draws entries only (rail.tsx lights the parent while a child is open).
   */
  children?: readonly NavEntryView[];
}

/**
 * The nav as the sidebar draws it. `onSystemApp`: the page on screen is a system app or lies under
 * one (lib/system-apps.ts), where the App Center's row is lit, since that is where those open.
 * `appRowLit`: an app's own row in the Apps list is the current page (an app window is open under
 * `/apps?app=…`, or a system app is on screen), so the App Center's row is not: it is lit only
 * while its grid is what shows.
 */
export function createMainSidebarNavigation(
  scope: MainSidebarState,
  onSystemApp = false,
  appRowLit = false,
) {
  const {
    location,
    locale,
    user,
    slotBadges,
    modeStates,
    currentMode,
    notes,
    navPages,
    onNavigate,
    pendingNavPath,
    openNavPath,
  } = scope;

  /** The pages each entry carries below it (lib/nav-pages.ts), by the entry's key. */
  const childKeys = navChildKeysFor(navPages, user?.isAdmin === true);
  /** A development-mode page as the nav draws it; nothing for a key with no page. */
  const devNavRow = (key: string): NavEntryView[] => {
    const page = navPages.find((page) => page.key === key);
    if (page === undefined) return [];
    // A page names itself in the interface's language (PageData.title / titleZh).
    return [{ key, to: page.path, label: pageTitle(page, locale), icon: page.icon ?? key }];
  };

  /**
   * The nav's page entries in the current mode, in order. Development mode: the main nav's pages
   * minus the entries this user's role cannot reach (Agents and the App Center), each with the
   * pages under it; New chat heads them in the fixed block (main-frame.tsx). A contributed mode:
   * its own rows (company mode: the organization's six pages and the company-mode pages plugins
   * add — channels are not among them, they are the list below).
   */
  const navEntries: NavEntryView[] =
    currentMode >= 0
      ? modeStates[currentMode]!.navItems.map((item) => ({
          key: item.key,
          to: item.to,
          label: item.label,
          icon: item.icon,
          children: item.children?.map((child) => ({
            key: child.key,
            to: child.to,
            label: child.label,
            icon: child.icon,
          })),
        }))
      : navKeysFor(navPages, user?.isAdmin === true).flatMap((key) =>
          devNavRow(key).map((entry) => ({
            ...entry,
            children: (childKeys.get(key) ?? []).flatMap(devNavRow),
          })),
        );

  /**
   * One page entry: the column's nav row, bound to its route and its badge trail. In development
   * mode two entries sit on badge trails — Agents (an outdated kernel, fixed on the Agent settings
   * page two clicks down) and the App Center, whose one dot covers the system apps' trails
   * (Plugins, Models and the Cost Center, each cleared on its page; lib/system-app-notes.ts) and
   * whose hint joins their sentences. The row's own label is visible, so the hint only adds what
   * the dot means (marked extra, so it shows over the visible label), and the accessible name
   * keeps the label as its prefix. The dot hangs at the row's right edge, vertically centred on
   * the row.
   *
   * A row with nowhere to go (company mode before there is an organization) keeps its place and
   * its glyph, muted, with nothing to click or tab to.
   */
  const renderNavEntry = ({ key, to, label, icon, children }: NavEntryView) => {
    if (to === null) {
      return (
        <SidebarMenuItem key={key}>
          <SidebarMenuButton disabled>
            <DestinationIcon name={icon} />
            <span>{label}</span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      );
    }
    const note = currentMode < 0 ? (notes.get(key) ?? null) : null;
    const active =
      pendingNavPath !== null
        ? pendingNavPath === to
        : to === APP_CENTER_PATH
          ? !appRowLit && (isCurrentPath(to, location.pathname) || onSystemApp)
          : isCurrentPath(to, location.pathname);
    const handleNavClick = (e: ReactMouseEvent<HTMLElement>) => {
      if (!e.defaultPrevented && isPlainClick(e) && to !== location.pathname) {
        e.preventDefault();
        openNavPath(to);
      }
      // Closes the mobile drawer; the deferred navigation must not skip it.
      onNavigate?.();
    };
    const button = (
      <SidebarMenuButton
        isActive={active}
        render={<Link to={to} aria-current={active ? "page" : undefined} />}
        onClick={handleNavClick}
        {...(note !== null ? { "aria-label": `${label} · ${note}` } : {})}
      />
    );
    const content = (
      <>
        <DestinationIcon name={icon} />
        <span>{label}</span>
      </>
    );
    return (
      <SidebarMenuItem key={key}>
        {note !== null ? (
          // The sentence is not on screen beside the label: the hint shows it.
          <Tooltip>
            <TooltipTrigger render={button}>{content}</TooltipTrigger>
            <TooltipContent side="right">{note}</TooltipContent>
          </Tooltip>
        ) : (
          <SidebarMenuButton
            isActive={active}
            render={<Link to={to} aria-current={active ? "page" : undefined} />}
            onClick={handleNavClick}
          >
            {content}
          </SidebarMenuButton>
        )}
        {note !== null && (
          <SidebarMenuBadge>
            <UpdateDot />
          </SidebarMenuBadge>
        )}
        {children !== undefined && children.length > 0 && (
          /* A child is a plain indented row under its parent. */
          <SidebarMenuSub>
            {children.map((child) => {
              const childActive = child.to !== null && isCurrentPath(child.to, location.pathname);
              return (
                <SidebarMenuSubItem key={child.key}>
                  {child.to === null ? (
                    <SidebarMenuSubButton aria-disabled>
                      <span>{child.label}</span>
                    </SidebarMenuSubButton>
                  ) : (
                    <SidebarMenuSubButton
                      isActive={childActive}
                      render={
                        <Link to={child.to} aria-current={childActive ? "page" : undefined} />
                      }
                      onClick={() => onNavigate?.()}
                    >
                      <span>{child.label}</span>
                    </SidebarMenuSubButton>
                  )}
                </SidebarMenuSubItem>
              );
            })}
          </SidebarMenuSub>
        )}
      </SidebarMenuItem>
    );
  };

  /**
   * The account row at the column's foot, the sidebar block's NavUser: the avatar, the name and
   * under it the id (once a nickname stands in for it) and the role, and the chevrons that say it
   * opens a menu (user-menu.tsx, the one the collapsed rail opens too). A note a plugin
   * contributed for the account is named on the trigger (hint and accessible name). At its right
   * the update button, shown only while the software update has something to do or something
   * moving: the update's one prompt, so the avatar carries no dot for it.
   */
  const accountNote = notes.get("account") ?? null;
  const accountName = user?.displayName ?? user?.userId ?? "";
  const accountDetail = [
    user?.displayName !== undefined ? user.userId : null,
    user?.isAdmin ? S.auth.admin : null,
  ]
    .filter((part) => part !== null)
    .join(" · ");
  const accountRow = (
    <div className="flex min-w-0 items-center gap-1">
      <div className="min-w-0 flex-1">
        <UserMenu
          trigger={({ open }) => (
            <SidebarMenuButton
              size="lg"
              isActive={open}
              {...(accountNote !== null ? { "aria-label": `${accountName} · ${accountNote}` } : {})}
            />
          )}
          {...(accountNote !== null ? { tooltip: accountNote } : {})}
        >
          <AccountAvatar user={user} size="default" />
          <span className="grid min-w-0 flex-1 text-start leading-tight">
            <span className="truncate font-medium">{accountName}</span>
            {accountDetail !== "" && (
              <span className="truncate text-xs text-muted-foreground">{accountDetail}</span>
            )}
          </span>
          {marksFor(slotBadges, "account").map(({ id, Mark }) => (
            <Mark key={id} />
          ))}
          <span className="ms-auto flex">
            <ControlIcon icon={ChevronsUpDownIcon} />
          </span>
        </UserMenu>
      </div>
      {/* Its own control beside the trigger; an open account menu closes on the click outside it. */}
      <SidebarUpdate />
    </div>
  );
  return {
    ...scope,
    navEntries,
    renderNavEntry,
    accountRow,
  };
}
export type MainSidebarView = ReturnType<typeof createMainSidebarNavigation>;
