/**
 * The app's layout route: the UI package's `AppShell` bound to the app's state.
 * - >=md: the navigation column holds the pinned sidebar (Project / new chat / nav / Session list /
 *   user config), or the rail while it is folded, beside the page;
 * - <md: the phone's top bar (the drawer button + the product's name) above the page, and the
 *   sidebar in a drawer.
 * The shell owns the wallpaper and navigation's separate glass layer, so the columns make no
 * stacking context that could trap their menus.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Outlet, useLocation, useMatch, useNavigate } from "react-router";
import {
  AppShell,
  CloseIcon,
  Drawer,
  ICONS,
  MobileTopBar,
  NoticeStrip,
  Rail,
  RailAccountButton,
  RailDivider,
  RailItem,
  Tooltip,
  UpdateDot,
  UserAvatar,
} from "@prismshadow/penguin-ui";
import * as api from "../../api/endpoints";
import { nagsAboutInitialPassword } from "../../lib/account-menu";
import { S } from "../../lib/strings";
import { onCommand } from "../../lib/shortcuts/dispatcher";
import { useShortcutTitle } from "../../lib/shortcuts/use-keymap";
import { latestConversation, withoutOrgSessions } from "../../lib/session-grouping";
import { usePublishedSessionCompletion } from "../../rescue/session-completion";
import { navKeysFor } from "../../lib/nav-group-collapse";
import { navNoteFor, useUpdateBadges } from "../../features/todos";
import { backgroundStyle, useBackground } from "../../state/background";
import { useAuth } from "../../state/auth";
import { useProject } from "../../state/project";
import { useSessions } from "../../state/sessions";
import { useCompletionNotifications } from "../../state/use-completion-notifications";
import { useTrayLocale } from "../../state/use-tray-locale";
import { NAV_ICONS } from "../../lib/nav-icons";
import { useCompany } from "../../features/company/company-state";
import { COMPANY_NAV_ICONS, ORG_PAGE_ICONS } from "../../features/company/company-nav-icons";
import { ChannelRailRows, DefaultChannelRailRow } from "../../features/company/channel-sidebar";
import { DeskRailRows, TempSessionRailRows } from "../../features/company/org-session-groups";
import {
  COMPANY_NAV_KEYS,
  ORG_PAGE_RENDERERS,
  orgPagePath,
  orgPageRows,
  parseOrgKey,
} from "../../features/company/company-nav";
import { useOrgPages } from "../../features/company/use-org-pages";
import { NEW_CHAT_ICON, Sidebar } from "./sidebar";
import { FindBar } from "../find/find-bar";
import { UserMenu } from "../../web-app/sidebar/user-menu";
import { isCurrentPath, renderRouterLink } from "../../web-app/sidebar/router-link";
import { DRAFT_SESSION_ID } from "@prismshadow/penguin-server/api";
import { useNewChat } from "../../features/chat/use-new-chat";
import { ChangePasswordDialog } from "../account/change-password-dialog";
import { AppInfoDialog } from "../account/app-info-dialog";
import { TerminalDockRuntime } from "../../features/terminal";
import { StatusBar } from "./status-bar";
import { ShortcutRuntime } from "../../features/settings/shortcut-runtime";
import { BuiltinBrowserLayer } from "../../features/builtin-browser/browser-layer";
import { dispatchBrowser } from "../../features/builtin-browser/browser-store";
import { setDockScope } from "../../features/dock/dock-state";

/**
 * Whether the pinned sidebar (or its rail) is on screen: the shell's navigation column is
 * `hidden md:block`, and Tailwind's `md` is 768px at the browser's default font size — a media
 * query ignores the app's 18px root. Below it the drawer's own sidebar answers the commands while
 * it is open.
 */
function pinnedSidebarOnScreen(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches;
}

/**
 * The folded navigation column: the unfold button on top; below it, in product-specified order,
 * last conversation / new chat / Agents / Models / Plugins / Machines (admins) / Cost Center /
 * Evaluation Center; the user avatar at the bottom, opening the same account menu the pinned
 * sidebar's avatar does. No logo.
 *
 * In company mode the top slot is the organization's all-hands channel, the slot after it stays
 * empty, the organization's pages replace the development ones, and its other channels, desks
 * and Temporary entries follow. The rail carries no work-mode toggle in either mode: the mode is
 * switched from the pinned sidebar's Development | Company switch, so a folded sidebar keeps
 * only entries that lead somewhere.
 *
 * Every entry is an icon with no visible label, so each carries a localized name and the same
 * words in a styled tooltip (the package's `RailItem`). The entries' names come from the same
 * strings as the pinned nav's, so the rail follows the UI language with it.
 */
function CollapsedRail({ onExpand }: { onExpand: () => void }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { currentProject, setCurrentAgentId } = useProject();
  const { sessions, loading } = useSessions();
  /**
   * Passive: the layout above owns the one fetch per session, so the rail only reads the
   * shared caches — and gets pushed a result that lands while it is mounted. The avatar
   * mirrors the pinned sidebar's software dot (the user menu behind it holds the App info row);
   * every other badge here rides on a page entry, which is where its trail continues.
   */
  const badges = useUpdateBadges();
  const company = useCompany();
  const location = useLocation();
  /**
   * Company mode: the all-hands channel takes the top slot, the organization's pages replace
   * the development ones, and its other channels follow them as rows.
   */
  const inCompany = company.workMode === "company";
  const navOrg = parseOrgKey(company.currentOrgKey ?? company.lastOrgKey);
  /** The company-mode pages plugins contribute: entries after the organization's six, as in the pinned sidebar. */
  const contributedOrgPages = useOrgPages();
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

  /** Mirrors the pinned sidebar's "New chat" (use-new-chat.ts): parks any typed-but-unsent draft text first, then opens a draft that names nothing, so it starts on the Project's new-chat defaults. */
  const newChat = useNewChat();

  /** Page entries (after the top slot and new chat): the pinned nav's manifest, routes
      and labels, in its order, and all of them whether pinned or collapsible there — the
      rail has no fold. Traces is not among them: reading a Trace happens in the chat
      toolbar's panel switcher, which is the only place it happens. */
  const pages: ReadonlyArray<{
    key: string;
    /** Where the entry leads — null while company mode has no organization, which renders it disabled. */
    to: string | null;
    label: string;
    icon: string;
    note: string | null;
  }> = inCompany
    ? [
        ...COMPANY_NAV_KEYS.map((key) => ({
          key,
          // The six entries keep their places with no organization, disabled: a rail that
          // empties itself reads as a broken shell rather than as an empty one.
          to: navOrg === null ? null : orgPagePath(navOrg.projectId, navOrg.orgId, key),
          label: S.nav.org[key],
          icon: COMPANY_NAV_ICONS[key],
          note: null as string | null,
        })),
        // A contributed page's entry: its dot says the proposals have unread events, and the
        // tooltip says how many, since the rail has no room for the count itself.
        ...orgPageRows(contributedOrgPages, navOrg).map((row) => {
          const count = row.renderer === "OrgProposalsPage" ? company.unreadProposals : 0;
          return {
            key: row.key,
            to: row.to,
            label: S.nav.org[ORG_PAGE_RENDERERS[row.renderer].label],
            icon: ORG_PAGE_ICONS[row.renderer],
            note: count > 0 ? S.company.proposals.unreadNote(count) : null,
          };
        }),
      ]
    : navKeysFor(user?.isAdmin === true).map((key) => ({
        key,
        to: `/${key}`,
        label: S.nav[key],
        icon: NAV_ICONS[key],
        note: navNoteFor(badges, `/${key}`),
      }));

  /**
   * The rail's avatar hangs its menu off the rail's OUTER edge rather than over the rail:
   * measured at click time as a zero-size point at the avatar's bottom and the aside's right,
   * so a 48px column cannot hold (or clip) a 224px panel. A virtual anchor is a position, not
   * an element, so `anchorOwner` is what tells the panel which scrolls moved it.
   */
  const avatarRef = useRef<HTMLButtonElement>(null);
  const [menuAnchor, setMenuAnchor] = useState<{
    top: number;
    bottom: number;
    left: number;
    right: number;
  } | null>(null);
  const measureMenuAnchor = () => {
    const button = avatarRef.current;
    if (!button) return null;
    const rect = button.getBoundingClientRect();
    const left = (button.closest("aside")?.getBoundingClientRect().right ?? rect.right) + 4;
    return { top: rect.bottom, bottom: rect.bottom, left, right: left };
  };

  /**
   * The avatar's accessible name names the signed-in account — its nickname once there is one,
   * since that is the name the account chose to be called. The trigger itself is nothing but an
   * avatar, so without this the collapsed rail offers a control with no name at all; the visible
   * tooltip says what the control does instead, because neither an initial in a circle nor a
   * photograph is a name a reader needs read back. Both carry what the update trail is waiting
   * on, which from this rail is the only route left to the App info row.
   */
  const accountName = user?.displayName ?? user?.userId;
  const avatarName =
    badges.softwareNote !== null
      ? `${accountName ?? ""} · ${badges.softwareNote}`
      : (accountName ?? S.auth.admin);
  const avatarTooltip =
    badges.softwareNote !== null
      ? `${S.nav.userSettings} · ${badges.softwareNote}`
      : S.nav.userSettings;
  const expandTitle = useShortcutTitle(S.nav.expandSidebar, "sidebar.toggle");

  return (
    <Rail
      head={
        <RailItem
          label={S.nav.expandSidebar}
          tooltip={expandTitle}
          glyph={ICONS.chevronRightPipe}
          onClick={onExpand}
          className="shrink-0"
        />
      }
      foot={
        /* The account menu opens here, on the rail, instead of the avatar expanding the sidebar
           first: appearance and Settings, the App info row and signing out all stay one click
           away while collapsed. Same component as the pinned sidebar's (user-menu.tsx). */
        <UserMenu
          className="mt-auto shrink-0"
          menuClass="w-56 origin-bottom-left"
          portal={{ direction: "up", align: "left" }}
          anchorRect={menuAnchor}
          anchorOwner={() => avatarRef.current}
          trigger={({ open, toggle }) => (
            /* The tooltip names the same avatar the open menu hangs off, so it stands down
               while the menu is up rather than covering it. */
            <Tooltip label={avatarTooltip} suppressed={open}>
              <RailAccountButton
                buttonRef={avatarRef}
                label={avatarName}
                expanded={open}
                onClick={() => {
                  setMenuAnchor(measureMenuAnchor());
                  toggle();
                }}
              >
                <UserAvatar
                  userId={user?.userId ?? "?"}
                  {...(user?.displayName !== undefined ? { displayName: user.displayName } : {})}
                  {...(user?.avatarRev !== undefined
                    ? { avatar: api.meAvatarUrl(user.avatarRev) }
                    : {})}
                >
                  {/* Update reminder, mirroring the pinned sidebar's avatar: the App info row sits
                      in the menu this opens, and the label above names what is waiting. */}
                  {badges.software !== null && <UpdateDot />}
                </UserAvatar>
              </RailAccountButton>
            </Tooltip>
          )}
        />
      }
    >
      {/* 1. Last conversation: a history mark (a clock read backwards) — the entry goes BACK to
          where the user was. Lit on any non-draft conversation. Dimmed/disabled (tooltip kept)
          only once the list has settled with no non-archived Session — while it is still
          loading the entry keeps its normal look (no flash) and a click is a graceful no-op.
          Company mode gives the slot to the organization's all-hands channel instead: an
          organization's conversations are its channels, and the one everyone is in is where a
          person goes back to. */}
      {inCompany ? (
        <DefaultChannelRailRow org={navOrg} />
      ) : (
        <RailItem
          label={S.nav.lastConversation}
          glyph={ICONS.history}
          active={onConversation}
          disabled={!lastSession && !loading}
          onClick={openLastSession}
        />
      )}
      {/* 2. New chat: lit while on the draft page (pinned-sidebar convention). Company mode
          leaves this slot empty — a channel is made rarely, from the channel list's own header,
          and the rail carries no create control of its own. */}
      {!inCompany && (
        <RailItem
          label={S.chat.newSessionMenu}
          glyph={NEW_CHAT_ICON}
          active={activeSessionId === DRAFT_SESSION_ID}
          onClick={newChat}
        />
      )}
      {/* 3 onward. Page entries. Four sit on a badge trail — Agents (an outdated kernel),
          Plugins, Models and the Cost Center. The dot is decorative: this rail's icons have no
          visible label, so the name and the hint carry both the entry and what is waiting. An
          entry with nowhere to go keeps its place, muted, with nothing to click or tab to. */}
      {pages.map((item) => {
        const label = item.note !== null ? `${item.label} · ${item.note}` : item.label;
        return (
          <RailItem
            key={item.key}
            label={label}
            glyph={item.icon}
            href={item.to ?? ""}
            disabled={item.to === null}
            active={item.to !== null && isCurrentPath(item.to, location.pathname)}
            renderLink={renderRouterLink}
            {...(item.note !== null ? { badge: <UpdateDot /> } : {})}
          />
        );
      })}
      {/* The organization's other channels, its desks and then its Temporary entries, under the
          pages the way they sit under the nav in the pinned sidebar. A hairline says where each
          run ends (the channels and the Temporary entries draw their own, and only when they
          have rows); a channel row carries its own unread count and a desk or an entry its
          running dot, since a rail with no labels must still say how much is waiting. */}
      {inCompany && navOrg !== null && (
        <>
          <ChannelRailRows projectId={navOrg.projectId} orgId={navOrg.orgId} />
          <RailDivider />
          <DeskRailRows projectId={navOrg.projectId} orgId={navOrg.orgId} />
          <TempSessionRailRows projectId={navOrg.projectId} orgId={navOrg.orgId} />
        </>
      )}
    </Rail>
  );
}

export function AppLayout() {
  const { currentProject } = useProject();
  const { user, desktopMode, sessionVia } = useAuth();
  // The docks belong to the conversation they were arranged in, so switching Sessions
  // switches the arrangement with it (dock-state.ts). The draft page's route id ("new" /
  // a parked draft id) is a scope of its own, handed to the Session the first send
  // creates; pages with no Session scope to a placeholder. Layout effect, not a plain
  // one: it has to land before the chat page's docks paint, or the outgoing
  // conversation's docks flash on the incoming one.
  const dockScope = useMatch("/chat/:sessionId")?.params.sessionId ?? null;
  useLayoutEffect(() => {
    const projectId = currentProject?.projectId ?? null;
    const provisional = dockScope === "new" || dockScope?.startsWith("draft-");
    const scope = provisional
      ? `${projectId ?? "~none"}:${dockScope}`
      : (dockScope ?? (projectId === null ? null : `~project:${projectId}`));
    dispatchBrowser({ type: "scope", scope, projectId });
    setDockScope(dockScope);
  }, [dockScope, currentProject?.projectId]);
  // Desktop shell only (gated inside): system notification when a task finishes while
  // the window is unfocused.
  useCompletionNotifications();
  // Desktop shell only: keeps the tray menu in the language this window is in.
  useTrayLocale();
  // The single eager owner of the update checks (use-update-badges.ts): one request per
  // browser session, so a dot can be there on a fresh load instead of waiting for someone to
  // open the sidebar menu. Every other anchor reads the same caches passively.
  const badges = useUpdateBadges(true);
  // The palette is mounted at the App root, outside the providers; this layout is the mount
  // that holds the sessions, so it publishes its `session-…` completion for it (the palette
  // reads it through lib-free module state, the way lib/terminal-machines.ts publishes).
  usePublishedSessionCompletion();
  // The drawer holds the sidebar, so the drawer button is named after what the sidebar lists:
  // conversations in development mode, channels in company mode.
  const company = useCompany();
  const drawerName =
    company.workMode === "company" ? S.company.channels.drawerLabel : S.chat.sessionList;
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  // Initial-password banner dismissal: server-persisted per user (ui_prefs). null = prefs not
  // hydrated yet — the banner stays unrendered until the stored answer arrives, so an already
  // dismissed banner never flashes before disappearing. Hydration only runs when the banner
  // would show at all; unreachable prefs fail open (treated as not dismissed, banner shows).
  const [passwordBannerDismissed, setPasswordBannerDismissed] = useState<boolean | null>(null);
  const passwordBannerRelevant =
    Boolean(user?.passwordIsInitial) && nagsAboutInitialPassword({ desktopMode, sessionVia });
  useEffect(() => {
    if (!passwordBannerRelevant) return;
    let cancelled = false;
    void api
      .getPrefs()
      .then((res) => {
        if (!cancelled)
          setPasswordBannerDismissed(res.prefs.initialPasswordBannerDismissed === true);
      })
      .catch(() => {
        if (!cancelled) setPasswordBannerDismissed(false);
      });
    return () => {
      cancelled = true;
    };
  }, [passwordBannerRelevant]);
  const dismissPasswordBanner = () => {
    setPasswordBannerDismissed(true);
    // Fire-and-forget: PUT /me/prefs merges shallowly; a lost write only costs persistence,
    // the banner is already hidden for this tab.
    void api.putPrefs({ initialPasswordBannerDismissed: true }).catch(() => undefined);
  };
  // Desktop sidebar collapse (persisted): collapsed state leaves a narrow rail to expand from.
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem("penguin.sidebarCollapsed") === "1",
  );
  const toggleCollapsed = () =>
    setCollapsed((v) => {
      const next = !v;
      localStorage.setItem("penguin.sidebarCollapsed", next ? "1" : "0");
      return next;
    });
  // The commands whose surface is this layout. Each declines (returns false, so the browser's
  // own key runs) when its effect could not be seen: the pinned sidebar exists only from the
  // `md` breakpoint up (below it the drawer's own sidebar answers while open), and company mode
  // has neither a session search nor a development New chat. New chat runs from here rather
  // than from the sidebar so it works with the sidebar collapsed to its rail. The search field
  // only exists in the expanded sidebar: with the rail showing, the command expands the sidebar
  // with the field already open (the pinned Sidebar mounts fresh on every expand and takes the
  // flag as its initial state); otherwise it declines and the sidebar's own handler takes it.
  const inCompany = company.workMode === "company";
  const newChat = useNewChat();
  const [openSearchOnExpand, setOpenSearchOnExpand] = useState(false);
  useEffect(() => {
    const offs = [
      onCommand("sidebar.toggle", () => {
        if (!pinnedSidebarOnScreen()) return false;
        setOpenSearchOnExpand(false);
        toggleCollapsed();
      }),
      onCommand("chat.new", () => {
        if (inCompany) return false;
        newChat();
      }),
      onCommand("sessions.search", () => {
        if (inCompany || !pinnedSidebarOnScreen() || !collapsed) return false;
        setOpenSearchOnExpand(true);
        toggleCollapsed();
      }),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, [collapsed, inCompany, newChat]);

  const background = useBackground();
  return (
    <AppShell
      background={
        background.image === null
          ? undefined
          : backgroundStyle(background.image, background.settings)
      }
      navCollapsed={collapsed}
      nav={
        collapsed ? (
          <CollapsedRail
            onExpand={() => {
              setOpenSearchOnExpand(false);
              toggleCollapsed();
            }}
          />
        ) : (
          <Sidebar
            onCollapse={() => {
              setOpenSearchOnExpand(false);
              toggleCollapsed();
            }}
            initialSearchOpen={openSearchOnExpand}
          />
        )
      }
      footer={
        /* The status bar across the very bottom: the footer slot, so it spans the window's
         * whole width — under the sidebar and the dock column, not only the main column
         * (admin-only — it renders nothing until its first poll answers). The bar is a fixed
         * part of the Web App this round; a plugin-provided bar would follow later. */
        <StatusBar />
      }
      overlays={
        <>
          {/* The App info dialog, opened from the account menu's App info row and the draft
              page's version badge alike; mounted here so it outlives both. */}
          <AppInfoDialog />
          <ChangePasswordDialog
            open={changePasswordOpen}
            onClose={() => setChangePasswordOpen(false)}
          />
          {/* Mobile: the sidebar in a drawer, on the navigation column's own fill. */}
          <Drawer
            open={drawerOpen}
            side="left"
            title={S.appName}
            onClose={() => setDrawerOpen(false)}
          >
            <div className="h-full bg-surface-muted">
              <Sidebar onNavigate={() => setDrawerOpen(false)} />
            </div>
          </Drawer>
          {/* The find bar (`find.open` / `find.all`): in the layout, so it serves every route
              that mounts a [data-find-region] container, not only the chat page. */}
          <FindBar />
        </>
      }
    >
      {/* The outermost menu on a phone: it carries a dot for EITHER trail, so its wording is
          the combined one — naming one of two updates would point at the wrong trail. Both
          trails continue inside the drawer's sidebar (the Agents entry, the user row's App info
          entry). */}
      <MobileTopBar
        title={S.appName}
        menuLabel={badges.note !== null ? `${drawerName} · ${badges.note}` : drawerName}
        {...(badges.note !== null ? { menuHint: badges.note } : {})}
        {...(badges.any ? { menuBadge: <UpdateDot /> } : {})}
        onMenu={() => setDrawerOpen(true)}
      />

      {/* Initial-password notice banner (seed/admin-set password): disappears once passwordIsInitial clears after a successful change.
          Hidden in desktop mode — the seed password there is random and never shown, so "change it" is meaningless nagging.
          Permanently dismissible via the X on the right (per-user ui_prefs); only rendered once
          hydrated prefs confirm it was never dismissed, so it does not flash-then-vanish on load. */}
      {passwordBannerRelevant && passwordBannerDismissed === false && (
        <NoticeStrip
          banner
          tone="attention"
          className="relative flex shrink-0 items-center justify-center gap-3 border-b px-8 py-1.5 text-xs"
        >
          <span>{S.account.initialPasswordBanner}</span>
          <button
            type="button"
            className="shrink-0 whitespace-nowrap font-medium underline underline-offset-2 hover:text-amber-950 dark:hover:text-amber-100"
            onClick={() => setChangePasswordOpen(true)}
          >
            {S.account.changeNow}
          </button>
          {/* Amber-toned twin of the shared CloseButton (same glyph + aria-label) — its hardcoded
              gray colors would clash here. Flat: hover feedback is icon-color-only (no background
              fill), same hover shades as the change-now link. Absolutely positioned at the right
              edge: near-full-height hit area without growing the banner and without transform (see
              the stacking-context note in the file header); the banner's symmetric px-8 keeps the
              centered text clear. */}
          <button
            type="button"
            aria-label={S.common.close}
            onClick={dismissPasswordBanner}
            className="absolute inset-y-0.5 right-1.5 flex items-center rounded-md px-1 text-amber-500 transition-colors duration-150 hover:text-amber-950 dark:text-amber-400/70 dark:hover:text-amber-100"
          >
            <CloseIcon size={12} />
          </button>
        </NoticeStrip>
      )}

      <main className="min-h-0 min-w-0 flex-1 overflow-hidden">
        <Outlet />
      </main>
      {/* The docks themselves render inside the chat page (features/dock); the xterm
          views live in this pool and are adopted into dock tab bodies by DOM handoff,
          so navigating between pages never reconnects a terminal. */}
      <TerminalDockRuntime />
      {/* Reconciles the shortcut mirror with the account's prefs and carries edits back. */}
      <ShortcutRuntime />
      {/* The built-in browser's pages (desktop app only): they live here, outside every page,
          and are laid over the dock's browser tab by coordinates — a webview moved in the DOM
          reloads, so navigating the app must never re-parent one. */}
      <BuiltinBrowserLayer />
    </AppShell>
  );
}
