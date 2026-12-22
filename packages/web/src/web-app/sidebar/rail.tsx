import { sidebarDeps } from "./deps";
import { currentModeIndex, sectionsIn } from "./modes";
import { useLocale } from "../../state/locale";
import { useMemo } from "react";
import { Link, useLocation, useMatch, useNavigate } from "react-router";
import {
  ContextMenuTrigger,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  cn,
} from "@prismshadow/penguin-kit";
import { ArchiveIcon, HistoryIcon, SettingsIcon, SquarePenIcon } from "kubai-icons-react/line";

import { S } from "../../lib/strings";
import { CommandKbd } from "../../components/ui/chord-kbd";
import { latestConversation, withoutOrgSessions } from "../../lib/session-grouping";
import { APP_CENTER_PATH } from "../../lib/app-center-path";
import { useOnSystemApp } from "../../lib/system-apps";
import { navChildKeysFor, navKeysFor } from "../../lib/nav-pages";
import { navPagesOf, pageTitle, useWebAppPages } from "../index";
import { useAuth } from "../../state/auth";
import { useProject } from "../../state/project";
import { useSessions } from "../../state/sessions";
import { requestSettings } from "../../lib/settings-request";

import { UserMenu } from "./user-menu";
import { isCurrentPath } from "./router-link";
import { AccountAvatar } from "./account-avatar";
import { CornerCount } from "../../components/ui/corner-mark";
import { ROW_MENU_MARK, RowContextMenu, pageMenu } from "../../components/ui/session-row-menu";
import { isDesktopShellWindow } from "../../lib/account-menu";
import type { NavNote } from "../../lib/nav-note";
import { ControlIcon, DestinationIcon } from "./nav-icon";
import { RailUpdate } from "./update-button";
import { HelpMenu } from "./account-footer";
import { SidebarToggle } from "../window-chrome";
import { DRAFT_SESSION_ID, useNewChat } from "@prismshadow/penguin-library-session/web";

/**
 * Every rail item centres what it holds in its button, so the icons and the avatar stand on one
 * axis, the rail's centre line (the rail is its button's width plus the group's padding on both
 * sides, app-layout.tsx).
 */
const RAIL_ITEM = "justify-center";

/**
 * The folded navigation column: the unfold button on top (in the desktop window it is the top
 * row's sidebar toggle instead, and the rail has none); below it, in product-specified order,
 * last conversation / new chat / Agents / App Center (the system apps are the App Center's tiles,
 * and its entry is lit on their pages); the user avatar at the bottom, opening the same account
 * menu the pinned sidebar's footer row does (its Projects, without the work mode), with Settings
 * above it and the update button above that while the software update has something to do or
 * something moving. No logo.
 *
 * In company mode the top slot is the organization's all-hands channel, the slot after it stays
 * empty, the organization's pages replace the development ones, and its other channels, desks
 * and Temporary entries follow. The rail carries no work-mode toggle in either mode: the mode is
 * switched from the pinned sidebar's Development | Company switch, so a folded sidebar keeps
 * only entries that lead somewhere.
 *
 * It is the kit's Sidebar collapsed to icons (the sidebar block with `collapsible="icon"`:
 * SidebarHeader > the trigger, SidebarGroup > SidebarMenu of SidebarMenuButtons with tooltips,
 * SidebarFooter > NavUser's avatar), with the rail's own entries:
 * every entry is an icon with no visible label, so each carries a localized name and the same
 * words in the kit's tooltip (`SidebarMenuButton`'s `tooltip`, shown only while collapsed). The entries' names come from the same
 * strings as the pinned nav's, so the rail follows the UI language with it.
 */
export function CollapsedRail({ onExpand }: { onExpand?: () => void }) {
  const { user, sessionVia } = useAuth();
  const ownMenus = isDesktopShellWindow({ sessionVia });
  const navPages = navPagesOf(useWebAppPages());
  /** On a system app's page the App Center's entry is lit (lib/system-apps.ts). */
  const onSystemApp = useOnSystemApp();
  const { locale } = useLocale();
  const childKeys = navChildKeysFor(navPages, user?.isAdmin === true);
  const navigate = useNavigate();
  const { currentProject, setCurrentAgentId } = useProject();
  const { sessions, loading } = useSessions();
  const { modes, sections, useModes, useNotes } = sidebarDeps.useDeps();
  const modeStates = useModes();
  const currentMode = currentModeIndex(modeStates);
  const modeKey = currentMode < 0 ? "dev" : modes[currentMode]!.key;
  const ModeTop = currentMode < 0 ? undefined : modes[currentMode]!.mode.RailTop;
  const notes = useNotes();
  const location = useLocation();
  /**
   * Company mode: the all-hands channel takes the top slot, the organization's pages replace
   * the development ones, and its other channels follow them as rows.
   */
  const inCompany = currentMode >= 0;
  const activeSessionId = useMatch("/chat/:sessionId")?.params.sessionId ?? null;
  /** On some conversation (any non-draft /chat/:id): the "you are here" state of the last-conversation entry. */
  const onConversation = activeSessionId !== null && activeSessionId !== DRAFT_SESSION_ID;

  /** Newest loaded conversation across the current Project (the user's own only — archived and background rows are never auto-opened; the flat list is only ordered per Agent). An organization's desk and ticket Sessions are never conversations of this list. */
  const lastSession = useMemo(() => latestConversation(withoutOrgSessions(sessions)), [sessions]);

  /** Mirrors Sidebar.openSession: the current Agent follows the opened Session's Agent. */
  const openLastSession = () => {
    if (!lastSession) return;
    setCurrentAgentId(lastSession.agentId);
    navigate(`/chat/${lastSession.sessionId}`);
  };

  /** The last conversation, with the page's right-click menu while there is one. */
  const lastChatButton = (
    <SidebarMenuButton
      aria-label={S.nav.lastConversation}
      tooltip={S.nav.lastConversation}
      isActive={onConversation}
      aria-disabled={!lastSession && !loading ? true : undefined}
      className={cn(RAIL_ITEM, ROW_MENU_MARK, "aria-disabled:opacity-50")}
      onClick={() => {
        if (lastSession || loading) openLastSession();
      }}
    >
      <ControlIcon icon={HistoryIcon} />
    </SidebarMenuButton>
  );
  const lastChatEntry = lastSession ? (
    <RowContextMenu getItems={() => pageMenu(`/chat/${lastSession.sessionId}`)}>
      <SidebarMenuItem>
        <ContextMenuTrigger render={lastChatButton} />
      </SidebarMenuItem>
    </RowContextMenu>
  ) : (
    <SidebarMenuItem>{lastChatButton}</SidebarMenuItem>
  );

  /** Mirrors the pinned sidebar's "New chat" (use-new-chat.ts): parks any typed-but-unsent draft text first, then opens a draft that names nothing, so it starts on the Project's new-chat defaults. */
  const newChat = useNewChat();

  /** Page entries (after the top slot and new chat): the pinned nav's manifest, routes
      and labels, in its order. Traces is not among them: reading a Trace happens in the chat
      toolbar's panel switcher, which is the only place it happens. */
  const pages: ReadonlyArray<{
    key: string;
    /** Where the entry leads — null while company mode has no organization, which renders it disabled. */
    to: string | null;
    label: string;
    icon: string;
    note: NavNote | null;
    childPaths?: readonly string[];
  }> =
    currentMode >= 0
      ? modeStates[currentMode]!.navItems.map((item) => ({
          ...item,
          note: notes.get(item.key) ?? null,
        }))
      : navKeysFor(navPages, user?.isAdmin === true).flatMap((key) => {
          const page = navPages.find((page) => page.key === key);
          return page === undefined
            ? []
            : [
                {
                  key,
                  to: page.path,
                  // A page names itself in the interface's language (PageData.title / titleZh).
                  label: pageTitle(page, locale),
                  icon: page.icon ?? key,
                  note: notes.get(key) ?? null,
                  childPaths: (childKeys.get(key) ?? []).flatMap(
                    (child) => navPages.find((page) => page.key === child)?.path ?? [],
                  ),
                },
              ];
        });

  /**
   * The avatar's accessible name names the signed-in account — its nickname once there is one,
   * since that is the name the account chose to be called. The trigger itself is nothing but an
   * avatar, so without this the collapsed rail offers a control with no name at all; the visible
   * tooltip says what the control does instead, because neither the default person glyph nor a
   * photograph is a name a reader needs read back. Both carry a note a plugin contributed for
   * the account, when there is one.
   */
  const accountName = user?.displayName ?? user?.userId;
  const accountNote = notes.get("account") ?? null;
  const avatarName =
    accountNote !== null
      ? `${accountName ?? ""} · ${accountNote.text}`
      : (accountName ?? S.auth.admin);
  // What the avatar opens: the account and its Projects, or (company mode, whose menu has no
  // Project rows) the account alone.
  const avatarSays = inCompany ? S.nav.account : S.nav.userSettings;
  const avatarTooltip = accountNote !== null ? `${avatarSays} · ${accountNote.text}` : avatarSays;

  return (
    <>
      {onExpand !== undefined && (
        // The same fold control as the column's, on the rail's centre line, in the same cell of
        // the same header: folding or unfolding leaves it where it was.
        <SidebarHeader className="items-center">
          <SidebarToggle side="right" />
        </SidebarHeader>
      )}
      <SidebarContent>
        <SidebarGroup>
          <nav aria-label={S.nav.mainNav}>
            <SidebarMenu indicator="soft">
              {/* 1. Last conversation: a history mark (a clock read backwards) — the entry goes
                BACK to where the user was. Lit on any non-draft conversation. Disabled (tooltip
                kept) only once the list has settled with no non-archived Session — while it is
                still loading the entry keeps its normal look (no flash) and a click is a graceful
                no-op. Company mode gives the slot to the organization's all-hands channel
                instead: an organization's conversations are its channels, and the one everyone
                is in is where a person goes back to. */}
              {inCompany ? (
                ModeTop ? (
                  <SidebarMenuItem>
                    <ModeTop />
                  </SidebarMenuItem>
                ) : null
              ) : (
                lastChatEntry
              )}
              {/* 2. New chat: lit while on the draft page (pinned-sidebar convention). Company
                mode leaves this slot empty — a channel is made rarely, from the channel list's
                own header, and the rail carries no create control of its own. */}
              {!inCompany && (
                <RowContextMenu getItems={() => pageMenu(`/chat/${DRAFT_SESSION_ID}`)}>
                  <SidebarMenuItem>
                    <ContextMenuTrigger
                      render={
                        <SidebarMenuButton
                          aria-label={S.chat.newSessionMenu}
                          tooltip={{
                            children: (
                              <>
                                {S.chat.newSessionMenu} <CommandKbd id="chat.new" />
                              </>
                            ),
                          }}
                          isActive={activeSessionId === DRAFT_SESSION_ID}
                          className={cn(RAIL_ITEM, ROW_MENU_MARK)}
                          onClick={newChat}
                        />
                      }
                    >
                      <ControlIcon icon={SquarePenIcon} />
                    </ContextMenuTrigger>
                  </SidebarMenuItem>
                </RowContextMenu>
              )}
              {/* 3 onward. Page entries. Two sit on badge trails — Agents (an outdated kernel) and
                the App Center, whose one count covers the system apps' trails (Plugins, Models and
                the Cost Center) and whose name joins their sentences. This rail's icons have no
                visible label, so the name and the hint carry both the entry and what is waiting. An
                entry with nowhere to go keeps its place, muted, with nothing to click or tab to. */}
              {pages.map((item) => {
                const label = item.note !== null ? `${item.label} · ${item.note.text}` : item.label;
                const active =
                  item.to !== null &&
                  ([item.to, ...(item.childPaths ?? [])].some((to) =>
                    isCurrentPath(to, location.pathname),
                  ) ||
                    (item.to === APP_CENTER_PATH && onSystemApp));
                const { to } = item;
                const button = (
                  <SidebarMenuButton
                    aria-label={label}
                    tooltip={label}
                    isActive={active}
                    disabled={to === null}
                    {...(to !== null
                      ? { render: <Link to={to} aria-current={active ? "page" : undefined} /> }
                      : {})}
                    className={cn("relative overflow-visible", RAIL_ITEM, ROW_MENU_MARK)}
                  >
                    <DestinationIcon name={item.icon} />
                    {item.note !== null && <CornerCount count={item.note.count} />}
                  </SidebarMenuButton>
                );
                // In a browser a link keeps the browser's own menu (main-navigation.tsx).
                return to === null || !ownMenus ? (
                  <SidebarMenuItem key={item.key}>{button}</SidebarMenuItem>
                ) : (
                  <RowContextMenu key={item.key} getItems={() => pageMenu(to)}>
                    <SidebarMenuItem>
                      <ContextMenuTrigger render={button} />
                    </SidebarMenuItem>
                  </RowContextMenu>
                );
              })}
            </SidebarMenu>
          </nav>
        </SidebarGroup>
        {/* The organization's other channels, its desks and then its Temporary entries, under
            the pages the way they sit under the nav in the pinned sidebar; a channel row carries
            its own unread count and a desk or an entry its running dot, since a rail with no
            labels must still say how much is waiting. */}
        {sectionsIn(sections, modeKey, "body").map(({ id, section: { Rail: SectionRail } }) =>
          SectionRail ? <SectionRail key={id} /> : null,
        )}
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          {/* The software update's one prompt, above the avatar it sits beside in the pinned
              sidebar; there only while the update has something to do or something moving. */}
          <RailUpdate className={RAIL_ITEM} />
          {/* The pinned footer's three buttons, one per row: help (its menu holds About), the
              archived chats and Settings, since the account menu holds none of them. */}
          <SidebarMenuItem>
            <HelpMenu
              trigger={<SidebarMenuButton aria-label={S.nav.help} className={RAIL_ITEM} />}
            />
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              aria-label={S.nav.archivedChats}
              tooltip={S.nav.archivedChats}
              className={RAIL_ITEM}
              onClick={() => requestSettings({ section: "archived" })}
            >
              <ControlIcon icon={ArchiveIcon} />
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              aria-label={S.settings.title}
              tooltip={S.settings.title}
              className={RAIL_ITEM}
              onClick={() => requestSettings()}
            >
              <ControlIcon icon={SettingsIcon} />
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            {/* The account menu opens here, on the rail, off its outer edge, instead of the
                avatar expanding the sidebar first: Settings, the App info row and signing out all
                stay one click away while collapsed. Same component as the pinned sidebar's
                (user-menu.tsx). The hint names what the control does and stands down while the
                menu is open. */}
            <UserMenu
              tooltip={avatarTooltip}
              groups={sectionsIn(sections, modeKey, "menu").map(({ id, section: { Full } }) => (
                <Full key={id} />
              ))}
              trigger={({ open }) => (
                <SidebarMenuButton
                  size="lg"
                  aria-label={avatarName}
                  isActive={open}
                  className={RAIL_ITEM}
                />
              )}
            >
              <AccountAvatar user={user} />
            </UserMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </>
  );
}
