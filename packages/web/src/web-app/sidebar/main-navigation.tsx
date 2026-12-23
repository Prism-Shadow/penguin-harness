import { cloneElement, type MouseEvent as ReactMouseEvent, type ReactElement } from "react";
import { Link } from "react-router";
import {
  ContextMenuTrigger,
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
import { navChildKeysFor, navKeysFor } from "../../lib/nav-pages";

import { APP_CENTER_PATH } from "../../lib/app-center-path";
import { isPlainClick } from "../../lib/shortcuts/plain-click";
import { pageTitle } from "../index";
import { isCurrentPath } from "./router-link";
import { noteLabel } from "../../lib/nav-note";
import { DestinationIcon } from "./nav-icon";
import { isDesktopShellWindow, opensInOwnWindow } from "../../lib/account-menu";
import { ROW_MENU_MARK, RowContextMenu, pageMenu } from "../../components/ui/session-row-menu";
import { projectDisplayName } from "../../state/project";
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
    sessionVia,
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
   * A page's row and its right-click menu. In a browser the row is a link and keeps the browser's
   * own menu for one; the desktop window has none, and gets the app's where it can open the page.
   */
  const ownMenu = (to: string) =>
    isDesktopShellWindow({ sessionVia }) && opensInOwnWindow(to, { sessionVia });
  const pageTrigger = (to: string, button: ReactElement) =>
    ownMenu(to) ? <ContextMenuTrigger render={button} /> : button;
  const withPageMenu = (key: string, to: string, row: ReactElement) =>
    ownMenu(to) ? (
      <RowContextMenu key={key} getItems={() => pageMenu(to)}>
        {row}
      </RowContextMenu>
    ) : (
      cloneElement(row, { key })
    );

  /**
   * One page entry: the column's nav row, bound to its route and its badge trail. In development
   * mode two entries sit on badge trails — Agents (an outdated kernel, fixed on the Agent settings
   * page two clicks down) and the App Center, whose one count covers the system apps' trails
   * (Plugins, Models and the Cost Center, each cleared on its page; lib/system-app-notes.ts) and
   * whose hint joins their sentences. The row ends with the count and its word where there is room
   * for them after the name, and the hint says what they are. The accessible name keeps the label as its prefix.
   *
   * A row with nowhere to go (company mode before there is an organization) keeps its place and
   * its glyph, muted, with nothing to click or tab to.
   */
  const renderNavEntry = ({ key, to, label, icon, children }: NavEntryView) => {
    if (to === null) {
      return (
        <SidebarMenuItem key={key}>
          <SidebarMenuButton size="compact" disabled>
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
        size="compact"
        isActive={active}
        className={ROW_MENU_MARK}
        render={<Link to={to} aria-current={active ? "page" : undefined} />}
        onClick={handleNavClick}
        {...(note !== null ? { "aria-label": `${label} · ${note.text}` } : {})}
      />
    );
    const content = (
      <>
        <DestinationIcon name={icon} />
        {/* One line of what wraps: a count that has no room beside the name drops off it. */}
        <span className="flex h-[1lh] min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-2 overflow-hidden">
          <span className="max-w-full truncate">{label}</span>
          {note !== null && (
            <span aria-hidden data-nav-count className="text-xs font-medium tabular-nums">
              {noteLabel(note)}
            </span>
          )}
        </span>
      </>
    );
    const trigger = pageTrigger(to, button);
    return withPageMenu(
      key,
      to,
      <SidebarMenuItem>
        {note !== null ? (
          // The sentence is not on screen beside the label: the hint shows it.
          <Tooltip>
            <TooltipTrigger render={trigger}>{content}</TooltipTrigger>
            <TooltipContent side="right">{note.text}</TooltipContent>
          </Tooltip>
        ) : (
          cloneElement(trigger, undefined, content)
        )}
        {children !== undefined && children.length > 0 && (
          /* A child is a plain indented row under its parent. */
          <SidebarMenuSub>
            {children.map((child) => {
              if (child.to === null)
                return (
                  <SidebarMenuSubItem key={child.key}>
                    <SidebarMenuSubButton aria-disabled>
                      <span>{child.label}</span>
                    </SidebarMenuSubButton>
                  </SidebarMenuSubItem>
                );
              const childActive = isCurrentPath(child.to, location.pathname);
              return withPageMenu(
                child.key,
                child.to,
                <SidebarMenuSubItem>
                  {cloneElement(
                    pageTrigger(
                      child.to,
                      <SidebarMenuSubButton
                        isActive={childActive}
                        render={
                          <Link to={child.to} aria-current={childActive ? "page" : undefined} />
                        }
                        onClick={() => onNavigate?.()}
                      />,
                    ),
                    undefined,
                    <span>{child.label}</span>,
                  )}
                </SidebarMenuSubItem>,
              );
            })}
          </SidebarMenuSub>
        )}
      </SidebarMenuItem>,
    );
  };

  /**
   * The column's foot (account-footer.tsx): the account's avatar and the current Project's name,
   * opening the account menu, then help, the archived chats and Settings. In company mode the
   * Project rows are not in the menu (the organization switcher heads the column), so the row
   * names the account instead. A note a plugin contributed for the account is named on the
   * anchor (hint and accessible name).
   */
  const accountNote = notes.get("account") ?? null;
  const accountName = user?.displayName ?? user?.userId ?? "";
  const footerLabel =
    currentMode < 0 && scope.currentProject
      ? projectDisplayName(scope.currentProject)
      : accountName;
  const accountMarks = marksFor(slotBadges, "account").map(({ id, Mark }) => <Mark key={id} />);
  const footer = {
    user,
    label: footerLabel,
    accountName,
    note: accountNote?.text ?? null,
    marks: accountMarks.length > 0 ? accountMarks : undefined,
  };
  return {
    ...scope,
    navEntries,
    renderNavEntry,
    footer,
  };
}
export type MainSidebarView = ReturnType<typeof createMainSidebarNavigation>;
