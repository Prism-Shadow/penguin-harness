import { backgroundStyle, useBackground } from "../state/background";
/**
 * The app's layout route, the kit's app-shell block bound to the app's state:
 *
 *   SidebarProvider
 *   └── AppShell
 *       ├── WindowNav            (the desktop window only: window-chrome.tsx)
 *       └── AppShellBody
 *           ├── Sidebar collapsible="icon" + SidebarResizeHandle
 *           │     the pinned column, or the rail while folded; on a phone, the kit's sheet
 *           └── SidebarInset
 *               ├── AppShellHeader md:hidden   (the phone's way to the sheet)
 *               ├── AlertBanner                (the initial-password notice)
 *               └── the page
 *
 * The desktop window has no title band: its top row is the sidebar's top row (the traffic
 * lights, the fold control, back and forward: `WindowNav`, pinned over it) beside the content
 * pane's header, which drags the window. The sidebar's one fold control is the kit's
 * `SidebarTrigger`: in that row in the desktop window, else at the top of the column (and of the
 * rail). The app's keymap owns its shortcut.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { Location } from "react-router";
import type { CSSProperties, ReactNode } from "react";
import { PageWorkspace } from "../lib/page-workspace";
import { usePageWorkspace } from "../lib/page-workspace-context";
import * as dock from "@prismshadow/penguin-library-session/web";
import {
  PAGE_MAIN_ID,
  PageArea,
  pageWaits,
  subscribePageWaits,
} from "@prismshadow/penguin-library-workspace/web/page-workspace";
import {
  AlertAction,
  AlertBanner,
  AlertDescription,
  AppShell,
  AppShellBody,
  AppShellSkipLink,
  AppShellHeader,
  Button,
  Sidebar as KitSidebar,
  SidebarInset,
  SidebarProvider,
  SidebarResizeHandle,
  SidebarTrigger,
  cn,
  useSidebar,
} from "@prismshadow/penguin-kit";
import { PanelLeftOpenIcon } from "kubai-icons-react/line";
import { TriangleAlertIcon, XIcon } from "lucide-react";
import * as api from "../api/endpoints";
import { nagsAboutInitialPassword } from "../lib/account-menu";
import { useSidebarWidth } from "../lib/sidebar-width";
import { S } from "../lib/strings";
import { onCommand } from "../lib/shortcuts/dispatcher";
import { onAiChatRequested } from "@prismshadow/penguin-web/internal";
import { useAiBridge } from "@prismshadow/penguin-library-agent/web/ai-create";
import { useWebAppLayers } from "./index";
import { webAppDeps } from "./deps";
import { useAuth } from "../state/auth";
import { useProject } from "../state/project";
import { useCompletionNotifications } from "../state/use-completion-notifications";
import { useTrayLocale } from "../state/use-tray-locale";
import { ChangePasswordDialog } from "../components/account/change-password-dialog";
import { UpdateFlowOwner } from "../lib/use-update-flow";
import { UpdateNotice } from "../components/account/update-notice";
import { HostCommandNotice } from "./host-command-notice";
import { ProjectConfigNotice, useConfigMended, useConfigNotice } from "./project-config-notice";

import { FindBar } from "../components/find/find-bar";
import { ShellPalette } from "./palette/shell-palette";
import { useDownloadsPalette } from "../components/downloads/downloads-panel";
import { windowBridge } from "../lib/window-bridge";
import { fadeIn, leaveInPlace, springMs, usePresence } from "../lib/swap-fade";
import { WindowNav, WindowNavHole } from "./window-chrome";
import { useWindowMaterial } from "./window-material";
import { CornerCount } from "../components/ui/corner-mark";
import { useDesktopMenu } from "./desktop-menu";
import { ControlIcon } from "./sidebar/nav-icon";

/** The pinned sidebar's width until the reader drags its edge. */
const DEFAULT_SIDEBAR_WIDTH = "20rem";
/**
 * The narrowest the reader can drag it: a session row's title floor, two marks and its state
 * still fit (the list drops a marked row's time below 17rem, main-session-row.tsx). A width kept
 * from before this floor is drawn at it.
 */
const SIDEBAR_MIN_WIDTH = 232;
const SIDEBAR_MAX_WIDTH = 480;

/**
 * Whether the pinned sidebar (or its rail) is on screen: the shell's navigation column is
 * `hidden md:block`, and Tailwind's `md` is 768px at the browser's default font size — a media
 * query ignores the app's root size. Below it the sheet's own sidebar answers the commands while
 * it is open.
 */
let pinnedMql: MediaQueryList | null = null;
let pinnedMatchMedia: typeof window.matchMedia | null = null;
function pinnedSidebarOnScreen(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  if (pinnedMatchMedia !== window.matchMedia) {
    pinnedMatchMedia = window.matchMedia;
    pinnedMql = window.matchMedia("(min-width: 768px)");
  }
  return pinnedMql?.matches ?? false;
}

let cachedRootFontPx: number | null = null;
let rootFontObserverStarted = false;
function rootFontPx(): number {
  if (cachedRootFontPx !== null) return cachedRootFontPx;
  if (typeof document === "undefined") return 16;
  const parsed = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  const px = Number.isFinite(parsed) && parsed > 0 ? parsed : 16;
  if (!rootFontObserverStarted && typeof MutationObserver !== "undefined") {
    rootFontObserverStarted = true;
    new MutationObserver(() => {
      cachedRootFontPx = null;
    }).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["style", "class", "data-theme"],
    });
  }
  cachedRootFontPx = px;
  return px;
}

/** The expanded column's width in px: the dragged width, else the app's own (20rem). */
function expandedSidebarPx(dragged: number | null): number {
  if (dragged !== null) return Math.max(SIDEBAR_MIN_WIDTH, dragged);
  return 20 * rootFontPx();
}

/** Whether the open right dock would crowd the chat beside the expanded column (`crowded`: did). */
function dockCrowdsChat(dragged: number | null, crowded = false): boolean {
  return (
    pinnedSidebarOnScreen() &&
    dock.rightDockCrowdsChat(window.innerWidth - expandedSidebarPx(dragged), crowded)
  );
}

/** How long a width of the window has to last before the column answers it (ms). */
const WIDTH_LASTS_MS = 150;

/**
 * One object until the answer flips. `held`: the reader has both open in this conversation.
 * `atOnce`: it flipped with another conversation or page.
 */
interface Crowding {
  crowds: boolean;
  held: boolean;
  atOnce: boolean;
}

/**
 * {@link dockCrowdsChat}, re-read on every dock change and window resize. The snapshot is the same
 * object until the answer flips, so the shell re-renders only then. What the window's width alone
 * flips has to last: a window being dragged passes through many.
 */
function useDockCrowdsChat(dragged: number | null): Crowding {
  const last = useRef({
    crowds: false,
    held: false,
    atOnce: false,
    instant: dock.instantVersion(),
  });
  /** What the answer was read from, and whether the width that flips it has lasted. */
  const from = useRef({ version: -1, dragged, lasted: false });
  const subscribe = useCallback(
    (onChange: () => void) => {
      let timer = 0;
      const resized = () => {
        const { crowds } = last.current;
        if (dockCrowdsChat(dragged, crowds) === crowds) {
          window.clearTimeout(timer);
          timer = 0;
        } else
          timer ||= window.setTimeout(() => {
            timer = 0;
            from.current.lasted = true;
            onChange();
          }, WIDTH_LASTS_MS);
      };
      const off = dock.subscribeDock(onChange);
      window.addEventListener("resize", resized);
      return () => {
        off();
        window.clearTimeout(timer);
        window.removeEventListener("resize", resized);
      };
    },
    [dragged],
  );
  return useSyncExternalStore(subscribe, () => {
    const version = dock.dockVersion();
    const { lasted } = from.current;
    if (!lasted && version === from.current.version && dragged === from.current.dragged)
      return last.current;
    from.current = { version, dragged, lasted: false };
    const crowds = dockCrowdsChat(dragged, last.current.crowds);
    const held = dock.areBothHeld();
    const instant = dock.instantVersion();
    if (crowds !== last.current.crowds || held !== last.current.held)
      last.current = { crowds, held, atOnce: instant !== last.current.instant, instant };
    else last.current.instant = instant;
    return last.current;
  });
}

interface LayoutProps {
  renderRoute: (location: string | Location) => ReactNode;
}
export function AppLayout(props: LayoutProps) {
  return (
    <PageWorkspace dock={dock}>
      <ShellLayout {...props} />
    </PageWorkspace>
  );
}

/** Whether the router's view transition is photographing the change right now. */
function viewTransitionPlaying(): boolean {
  try {
    return document.documentElement.matches(":active-view-transition");
  } catch {
    return false;
  }
}

/** Whether a shell has left the document before: the next one to mount fades in. */
let shellLeft = false;

function ShellLayout({ renderRoute }: LayoutProps) {
  const fullScreen = !!usePageWorkspace()?.exitFullScreen;
  // Going full screen (or back) drops or restores the shell around the page. The router plays
  // the theme's page transition for it (lib/page-workspace.tsx); where none is playing (a router
  // with no window to run one in), the shell fades through instead, on effects.default.
  const shellRef = useRef<HTMLDivElement>(null);
  const wasFullScreen = useRef(fullScreen);
  useLayoutEffect(() => {
    if (wasFullScreen.current === fullScreen) return;
    wasFullScreen.current = fullScreen;
    const shell = shellRef.current;
    if (shell === null || viewTransitionPlaying()) return;
    const fading = fadeIn(shell);
    return () => fading?.cancel();
  }, [fullScreen]);
  // A page outside the shell (an app's own full page, the sign-in screen) replaces it whole: the
  // shell fades out where it stood over the page arriving, instead of vanishing under its fade.
  // Coming back (from such a page, or a language switch remounting the tree) fades it in; the
  // first shell of the page's life does not, the boot layer hands over to it.
  useLayoutEffect(() => {
    const root = shellRef.current?.closest<HTMLElement>('[data-slot="sidebar-wrapper"]') ?? null;
    const fading = shellLeft && root !== null ? fadeIn(root) : null;
    return () => {
      fading?.cancel();
      shellLeft = true;
      leaveInPlace(root);
    };
  }, []);
  const { openAiChat } = useAiBridge();
  useEffect(() => onAiChatRequested(openAiChat), [openAiChat]);
  const background = useBackground();
  const { user, sessionVia } = useAuth();
  const { sidebar, drafts } = webAppDeps.useDeps();
  // Desktop shell only (gated inside): system notification when a task finishes while
  // the window is unfocused.
  useCompletionNotifications();
  // Desktop shell only: keeps the tray menu in the language this window is in.
  useTrayLocale();
  // Desktop shell only: the menu bar's entries run this window's commands, with its keys.
  useDesktopMenu();
  const layers = useWebAppLayers();
  // The phone's sheet holds the sidebar, so its button is named after what the sidebar lists:
  // conversations in development mode, the current mode's own list in another; its badge
  // covers every one inside (the sidebar's `menu` anchor).
  const column = sidebar.useColumnState();
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  // Initial-password banner dismissal: server-persisted per user (ui_prefs). null = prefs not
  // hydrated yet — the banner stays unrendered until the stored answer arrives, so an already
  // dismissed banner never flashes before disappearing. Hydration only runs when the banner
  // would show at all; unreachable prefs fail open (treated as not dismissed, banner shows).
  const [passwordBannerDismissed, setPasswordBannerDismissed] = useState<boolean | null>(null);
  const passwordBannerRelevant =
    Boolean(user?.passwordIsInitial) && nagsAboutInitialPassword({ sessionVia });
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
  const showPasswordBanner = passwordBannerRelevant && passwordBannerDismissed === false;
  // It closes on its height as it fades, so the page below moves up with it (lib/swap-fade.ts).
  const passwordBannerRef = useRef<HTMLDivElement>(null);
  const passwordBannerMounted = usePresence(passwordBannerRef, showPasswordBanner);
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
  // The pinned sidebar's width as the reader dragged its edge (persisted); folding keeps it, so
  // the sidebar comes back at the same width.
  const sidebarWidth = useSidebarWidth();
  // Decision DD: while a right dock would leave the chat under its reading width beside the
  // expanded column, the column steps to its rail, and comes back when the dock closes. The step is
  // never persisted, so the stored preference stays the reader's own. A reader who unfolds the
  // column beside the dock holds both open in that conversation (`held`) until the dock closes:
  // back there the column stands as it is, and does not step.
  const crowding = useDockCrowdsChat(sidebarWidth.width);
  const dockCrowds = crowding.crowds;
  useEffect(() => {
    if (!dockCrowds) dock.holdBoth(false);
  }, [dockCrowds]);
  const [fold, setFold] = useState({
    collapsed: collapsed || dockCrowds,
    crowding,
    atOnce: false,
  });
  const stepped = dockCrowds && !collapsed && !(crowding.held && !fold.collapsed);
  // A page without a dock brings the column back in its first frame, and not before: while the
  // conversation on screen stands in for the next one, the rail stands too, and the next one is
  // laid out for the column (`data-column-next`, styles.css). Every other fold has its motion.
  const next = collapsed || stepped;
  const returns = fold.collapsed && !next && fold.crowding !== crowding && crowding.atOnce;
  const waits = useSyncExternalStore(subscribePageWaits, () => returns && pageWaits());
  if (!waits && (fold.collapsed !== next || fold.crowding !== crowding))
    setFold({ collapsed: next, crowding, atOnce: returns });
  const shownCollapsed = fold.collapsed;
  // The other way about, only the reader's own press takes the column away: a dock that comes with
  // its conversation or opens by itself, and needs the room, is kept back (`keepDockBack`). The
  // first page after loading comes as it was left, since no column was on screen yet.
  const askRoom = () => {
    const crowds = dockCrowdsChat(sidebarWidth.width);
    // Brought back with the same margin, or the next pixel would fold the column for it.
    const fits = pinnedSidebarOnScreen() && !dockCrowdsChat(sidebarWidth.width, true);
    return { folds: crowds && !shownCollapsed && !dock.areBothHeld(), fits };
  };
  const room = useRef(askRoom);
  room.current = askRoom;
  useEffect(() => dock.keepDockBack(() => room.current()), []);
  // The reader's fold control acts on what they see: from a stepped rail it unfolds; otherwise it
  // flips the stored preference.
  const toggleShown = () => {
    if (dockCrowds) {
      dock.holdBoth(shownCollapsed);
      setFold((now) => ({ ...now, collapsed: !shownCollapsed, atOnce: false }));
    }
    if (!stepped) toggleCollapsed();
  };
  // The command palette's way back to a closed download window (the window itself floats in the
  // app's corner column, web-app/corner-stack.tsx).
  useDownloadsPalette();
  // The commands whose surface is this layout. Each declines (returns false, so the browser's
  // own key runs) when its effect could not be seen: the pinned sidebar exists only from the
  // `md` breakpoint up (below it the drawer's own sidebar answers while open), and a contributed
  // mode has neither a session search nor a development New chat. New chat runs from here rather
  // than from the sidebar so it works with the sidebar collapsed to its rail. The search field
  // only exists in the expanded sidebar: with the rail showing, the command expands the sidebar
  // with the field already open (the pinned Sidebar mounts fresh on every expand and takes the
  // flag as its initial state); otherwise it declines and the sidebar's own handler takes it.
  const inDefaultMode = column.inDefaultMode;
  const newChat = drafts.useNewChat();
  const [openSearchOnExpand, setOpenSearchOnExpand] = useState(false);
  useEffect(() => {
    const offs = [
      onCommand(
        "sidebar.toggle",
        () => {
          setOpenSearchOnExpand(false);
          toggleShown();
        },
        pinnedSidebarOnScreen,
      ),
      onCommand(
        "chat.new",
        () => newChat(),
        () => inDefaultMode,
      ),
      onCommand(
        "sessions.search",
        () => {
          setOpenSearchOnExpand(true);
          toggleShown();
        },
        () => inDefaultMode && pinnedSidebarOnScreen() && shownCollapsed,
      ),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, [collapsed, shownCollapsed, stepped, inDefaultMode, newChat]);

  const foldSidebar = () => {
    setOpenSearchOnExpand(false);
    toggleShown();
  };
  // In the desktop window the top row's toggle is the one fold button: the column offers none.
  const band = windowBridge() !== null;
  // The macOS material behind the sidebar, where the theme pack asks for it (window-material.ts).
  useWindowMaterial(background.image === null && !fullScreen);
  const menuName = column.listName;
  // Unfolding mounts the whole column (the session list) in the commit that opens the sidebar. Its
  // width is a main-thread transition, so a long mount would eat its front-loaded part and the
  // edge would jump most of the way in one frame. So the sidebar's gap and container keep the
  // rail's width until the work that commit set off has run, and only then widen; the column
  // is laid out at its full width meanwhile, clipped behind the rail as it fades. The hold is an
  // inline width on those two boxes alone, so neither holding nor letting go restyles the page.
  const lastShownCollapsed = useRef(shownCollapsed);
  useLayoutEffect(() => {
    const was = lastShownCollapsed.current;
    lastShownCollapsed.current = shownCollapsed;
    if (shownCollapsed || !was || fold.atOnce) return;
    const sidebar = shellRef.current?.querySelector<HTMLElement>(
      ':scope > [data-slot="app-shell-body"] > [data-slot="sidebar"]',
    );
    const boxes = sidebar
      ? [
          ...sidebar.querySelectorAll<HTMLElement>(
            ':scope > [data-slot="sidebar-gap"], :scope > [data-slot="sidebar-container"]',
          ),
        ]
      : [];
    const [measured] = boxes;
    if (measured === undefined) return;
    const HELD = "var(--sidebar-width-icon)";
    for (const box of boxes) box.style.width = HELD;
    const release = () => {
      for (const box of boxes) if (box.style.width === HELD) box.style.removeProperty("width");
    };
    // Let go once the mount's own follow-up work (its passive effects, its first measures) has run:
    // when the page is next idle, and at the latest one effects.fast beat after the next frame.
    let idle = 0;
    const frame = requestAnimationFrame(() => {
      const most = springMs(measured, "effects-fast");
      idle =
        typeof requestIdleCallback === "function"
          ? requestIdleCallback(release, { timeout: most })
          : window.setTimeout(release, most);
    });
    return () => {
      cancelAnimationFrame(frame);
      if (typeof cancelIdleCallback === "function") cancelIdleCallback(idle);
      else clearTimeout(idle);
      release();
    };
  }, [shownCollapsed]);
  const { currentProject } = useProject();
  const configMended = useConfigMended(currentProject);
  const configNotice = useConfigNotice(currentProject);
  const bannerMounted = passwordBannerMounted || configNotice.mounted;
  // Mirror banner presence onto <html> so view-transition rules do not need :root:has(...).
  useLayoutEffect(() => {
    if (!bannerMounted) return;
    document.documentElement.setAttribute("data-has-shell-banner", "");
    return () => {
      document.documentElement.removeAttribute("data-has-shell-banner");
    };
  }, [bannerMounted]);
  return (
    <SidebarProvider
      open={!shownCollapsed}
      onOpenChange={(open) => {
        if (open === shownCollapsed) foldSidebar();
      }}
      // The app's keymap owns the toggle (`sidebar.toggle`), rebindable like every command.
      keyboardShortcut={false}
      // The width the reader dragged it to, else the app's own: wider than the kit's 16rem, so a
      // conversation's title in the Session list keeps its words beside its marks and its age.
      // The rail's width is its button (8 units) between the group's padding (2 each side), in
      // the theme pack's spacing unit like both of them, so every rail item sits on the rail's
      // centre line whatever the unit; it is also the pane headers' height, so the rail's top
      // cell is square.
      style={
        {
          "--sidebar-width":
            sidebarWidth.width === null
              ? DEFAULT_SIDEBAR_WIDTH
              : `${Math.max(SIDEBAR_MIN_WIDTH, sidebarWidth.width)}px`,
          // On macOS's desktop window the rail is at least the traffic lights' room
          // (window-chrome.css), so the lights stay on it while the sidebar is folded.
          "--sidebar-width-icon": "var(--window-rail-width, calc(var(--spacing) * 12))",
        } as CSSProperties
      }
    >
      {/* The window is the chrome plane and the page a sheet laid on it (DESIGN.md §Elevation);
          over a wallpaper the image is the window, so the page stays flat on it. */}
      <AppShell
        ref={shellRef}
        className="ui-shell"
        variant={background.image === null ? "sheet" : "flat"}
        {...(background.image === null ? {} : { "data-wallpaper": "" })}
        {...(waits ? { "data-column-next": "" } : {})}
        {...(fold.atOnce ? { "data-column-at-once": "" } : {})}
      >
        {/* The keyboard's first stop: past the title bar and the sidebar to the page
            (p4-r1-a11y-005). The target is PageArea's <main>. */}
        <AppShellSkipLink target={PAGE_MAIN_ID} />
        {background.image !== null && (
          <div
            aria-hidden="true"
            data-wallpaper-layer
            className="pointer-events-none absolute inset-0"
            style={backgroundStyle(background.image, background.settings)}
          />
        )}
        {band && !fullScreen && <WindowNav />}
        <AppShellBody>
          {!fullScreen && (
            <KitSidebar collapsible="icon">
              <SidebarColumn
                collapsed={shownCollapsed}
                atOnce={fold.atOnce}
                band={band}
                onFold={foldSidebar}
                initialSearchOpen={openSearchOnExpand}
              />
              {/* The rail has no edge to drag. A double click drops the kept width, so the
                  column follows the app's own again. */}
              {!shownCollapsed && (
                <SidebarResizeHandle
                  min={SIDEBAR_MIN_WIDTH}
                  max={SIDEBAR_MAX_WIDTH}
                  onValueCommitted={sidebarWidth.onChange}
                  onReset={() => sidebarWidth.onChange(null)}
                />
              )}
            </KitSidebar>
          )}
          {/* Clear over a wallpaper, so the image shows behind the page (the UI package's
              wallpaper rules, keyed on `.ui-shell[data-wallpaper]`, clear the surfaces inside). */}
          <SidebarInset
            render={<div />}
            data-has-banner={bannerMounted ? "" : undefined}
            data-phone-count={column.menuNote?.count ? "" : undefined}
            className={cn(
              "min-h-0 overflow-hidden",
              background.image === null ? "bg-background" : "bg-transparent",
            )}
          >
            {/* The outermost menu on a phone: it carries a dot for EITHER trail, so its wording
                is the combined one — naming one of two updates would point at the wrong trail.
                Both trails continue inside the sheet's sidebar (the Agents entry, the user row's
                App info entry). */}
            {!fullScreen && (
              <PhoneTopBar
                label={
                  column.menuNote !== null ? `${menuName} · ${column.menuNote.text}` : menuName
                }
                waiting={column.menuNote?.count ?? 0}
              />
            )}

            {/* Initial-password notice banner (seed/admin-set password): disappears once
                passwordIsInitial clears after a successful change. Hidden in the desktop shell's own
                window — the seed password there is random and never shown, so "change it" is meaningless
                nagging. Permanently dismissible (per-user ui_prefs); only rendered once hydrated
                prefs confirm it was never dismissed, so it does not flash-then-vanish on load. */}
            {passwordBannerMounted && (
              <AlertBanner
                ref={passwordBannerRef}
                variant="warning"
                data-banner
                inert={!showPasswordBanner}
              >
                <TriangleAlertIcon />
                <AlertDescription className="flex flex-wrap items-center gap-x-3">
                  {S.account.initialPasswordBanner}
                  <Button
                    variant="link"
                    size="sm"
                    className="h-auto p-0"
                    onClick={() => setChangePasswordOpen(true)}
                  >
                    {S.account.changeNow}
                  </Button>
                </AlertDescription>
                <AlertAction>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={S.common.close}
                    onClick={dismissPasswordBanner}
                  >
                    <XIcon />
                  </Button>
                </AlertAction>
              </AlertBanner>
            )}

            {configNotice.mounted && (
              <ProjectConfigNotice ref={configNotice.ref} pageId={PAGE_MAIN_ID} />
            )}

            {/* The host's suggestion (the desktop shell's penguin install waiting for permission). */}
            <HostCommandNotice />

            <PageArea
              mended={configMended}
              renderRoute={renderRoute}
              layers={layers.map(
                ({ id, Component, area }) => area === "page" && <Component key={id} />,
              )}
            />
          </SidebarInset>
        </AppShellBody>
        {/* The update flow's owner (its polling and toasts; the account menu's App info row and
            the update button open Settings › About) and the one-time notice after an update. */}
        <UpdateFlowOwner />
        <UpdateNotice />
        <ChangePasswordDialog
          open={changePasswordOpen}
          onClose={() => setChangePasswordOpen(false)}
        />
        {/* The find bar (`find.open` / `find.all`): in the layout, so it serves every route that
            mounts a [data-find-region] container, not only the chat page. */}
        <FindBar />
        {/* The search palette with every source (⌘K, ⌘⇧P, the sidebar's Search row): here, inside
            the Project and its Session list, it stands in for the root's commands-only host. */}
        <ShellPalette />
        {/* The layers modules contributed (WebAppModule.layers): overlays and headless runtimes,
            mounted once here, outside every page, so navigating never remounts or re-parents
            one — a terminal would reconnect, a built-in browser's webview would reload. */}
        {layers.map(({ id, Component, area }) => area === "shell" && <Component key={id} />)}
        {/* Last, after every drag region of the shell, so WindowNav's buttons stay clickable. */}
        {band && !fullScreen && <WindowNavHole />}
      </AppShell>
    </SidebarProvider>
  );
}

/**
 * What the kit's Sidebar holds: on a phone (its sheet) the pinned column, closing the sheet as a
 * row is followed; from `md` up the pinned column, or the rail while folded.
 *
 * Folding keeps the column on screen until the container's width has closed over it, and the
 * column keeps its full width and its expanded layout meanwhile, so it is clipped by the closing
 * edge rather than emptied first and squeezed (p4-r1-motion-002), and no button in it turns into
 * a rail icon under the closing edge. Then the rail fades in where the column's
 * leading edge fades out. Unfolding shows the column at once, revealed as the width grows, while
 * the rail fades out over its leading edge. Every fade is opacity only, on the kit's effects.fast
 * spring (the UI package's `anim-fade` / `anim-fade-out`, which stay fades under reduced motion).
 *
 * `atOnce`: the column came back with another page, and nothing of the above plays.
 */
function SidebarColumn({
  collapsed,
  atOnce,
  band,
  onFold,
  initialSearchOpen,
}: {
  collapsed: boolean;
  atOnce: boolean;
  band: boolean;
  onFold: () => void;
  initialSearchOpen: boolean;
}) {
  const { sidebar } = webAppDeps.useDeps();
  const { isMobile, setOpenMobile } = useSidebar();
  const folded = useFoldedOnceClosed(collapsed);
  if (isMobile) return <sidebar.Column onNavigate={() => setOpenMobile(false)} />;
  const panes = (
    <>
      <FoldPane
        layout="expanded"
        shown={!folded}
        atOnce={atOnce}
        className="flex min-h-0 w-(--sidebar-width) flex-1 shrink-0 flex-col"
        leavingClassName="anim-fade-out pointer-events-none absolute inset-y-0 start-0 flex min-h-0 w-(--sidebar-width) flex-col"
      >
        <sidebar.Column
          {...(band ? {} : { onCollapse: onFold })}
          initialSearchOpen={initialSearchOpen}
        />
      </FoldPane>
      <FoldPane
        layout="icon"
        shown={folded}
        atOnce={atOnce}
        className="anim-fade flex min-h-0 flex-1 flex-col"
        leavingClassName="anim-fade-out pointer-events-none absolute inset-y-0 start-0 flex w-(--sidebar-width-icon) min-w-0! flex-col bg-sidebar"
      >
        <sidebar.Rail {...(band ? {} : { onExpand: onFold })} />
      </FoldPane>
    </>
  );
  if (!band) return panes;
  // The desktop window's top row over the column: it drags the window and keeps the room the
  // window's own controls sit in (`WindowNav`, pinned over it), so the column and the rail start
  // under it alike, and a pane leaving across the fold is pinned inside the box below it.
  return (
    <>
      <div data-window-drag aria-hidden="true" className="h-(--window-top-row) shrink-0" />
      <div className="relative flex min-h-0 flex-1 flex-col">{panes}</div>
    </>
  );
}

/**
 * One side of the fold, the column or the rail. While shown it is laid out in the column; when it
 * goes, the same element (never remounted) turns into an inert overlay pinned at the leading edge
 * that fades out, and it is removed once its fade and the container's width change have both
 * settled. Its state is its own, so removing it re-renders only this box.
 */
function FoldPane({
  layout,
  shown,
  atOnce,
  className,
  leavingClassName,
  children,
}: {
  /**
   * The layout its parts keep whatever the sidebar's state: the column stays laid out expanded
   * while the width closes over it, and the rail stays a rail while the width opens past it, so
   * nothing inside either one shrinks, grows or moves when the state flips (the kit's
   * `data-sidebar-layout`).
   */
  layout: "expanded" | "icon";
  shown: boolean;
  atOnce: boolean;
  className: string;
  leavingClassName: string;
  children: ReactNode;
}) {
  const [leaving, setLeaving] = useState(false);
  const [wasShown, setWasShown] = useState(shown);
  // A pane that comes back after the first render fades in (effects.fast), under the other pane's
  // fade out: its edge cross-fades with it while the width is still to grow.
  const [returned, setReturned] = useState(false);
  if (wasShown !== shown) {
    setWasShown(shown);
    setLeaving(!shown && !atOnce);
    if (shown) setReturned(!atOnce);
  }
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!leaving) return;
    const pane = ref.current;
    return whenWidthSettled(pane, () => setLeaving(false));
  }, [leaving]);
  if (!shown && !leaving) return null;
  // A leaving pane rests at opacity 0 at the end of its fade, which fills both ways, so the time it
  // waits for the width after the fade has ended never shows it again, and its removal cuts nothing.
  // No inline `opacity: 0` under it: the fade's keyframes name only their end, so an inline zero
  // would be its start too, and the pane would drop out on the first frame instead of fading.
  return (
    // The pane takes the sidebar's width and what it holds does not inherit it, so dragging the
    // edge restyles the pane and not every row (styles.css has the same line for the page).
    <div
      ref={ref}
      data-sidebar-layout={layout}
      inert={!shown}
      className={cn(
        "*:[--sidebar-width:initial]",
        shown ? (returned ? `anim-fade ${className}` : className) : leavingClassName,
      )}
    >
      {children}
    </div>
  );
}

/**
 * Calls `done` once nothing runs on `pane` or on the sidebar container holding it, and once the
 * container's latest width change has had its whole duration counted from its `transitionrun`.
 * That event can trail the transition's own start by frames on a busy page, and the width reads
 * as moving until then. A widening retargeted mid-way starts a new transition: it is waited on
 * again. With nothing running (a hidden document) `done` runs at once. Returns a cancel.
 */
function whenWidthSettled(pane: HTMLElement | null, done: () => void): () => void {
  const container = pane?.closest<HTMLElement>('[data-slot="sidebar-container"]') ?? null;
  let live = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let due = 0;
  const onRun = (event: TransitionEvent) => {
    if (event.target !== container || event.propertyName !== "width") return;
    const width =
      typeof CSSTransition === "function" && typeof container?.getAnimations === "function"
        ? container
            .getAnimations()
            .find((a) => a instanceof CSSTransition && a.transitionProperty === "width")
        : undefined;
    const total = width?.effect?.getComputedTiming().endTime;
    due = performance.now() + (typeof total === "number" ? total : 0);
  };
  container?.addEventListener("transitionrun", onRun);
  const running = () =>
    [pane, container]
      .flatMap((el) => (typeof el?.getAnimations === "function" ? el.getAnimations() : []))
      .filter((a) => a.playState === "running" || a.pending);
  const settle = () => {
    if (!live) return;
    const now = running();
    if (now.length > 0) {
      void Promise.allSettled(now.map((a) => a.finished)).then(settle);
      return;
    }
    const left = due - performance.now();
    if (left > 0) {
      timer = setTimeout(settle, left + 16);
      return;
    }
    done();
  };
  settle();
  return () => {
    live = false;
    clearTimeout(timer);
    container?.removeEventListener("transitionrun", onRun);
  };
}

/**
 * `collapsed`, except that a fold turns true only once the sidebar container's width transition
 * has run (its `transitionend`, or the time the running transition has left when that never
 * comes: reduced motion, a hidden tab).
 */
function useFoldedOnceClosed(collapsed: boolean): boolean {
  const [closed, setClosed] = useState(collapsed);
  useEffect(() => {
    if (!collapsed) {
      setClosed(false);
      return;
    }
    const container = document.querySelector<HTMLElement>('[data-slot="sidebar-container"]');
    const seconds = (value: string) =>
      Math.max(
        0,
        ...value
          .split(",")
          .map((part) => parseFloat(part) * (part.includes("ms") ? 0.001 : 1) || 0),
      );
    // The width transition itself says how long it has left; the computed lists can still be
    // the open state's (a shorter pair) when this runs, which cut the column mid-fold.
    const running =
      typeof CSSTransition === "function" && typeof container?.getAnimations === "function"
        ? container
            .getAnimations()
            .find((a) => a instanceof CSSTransition && a.transitionProperty === "width")
        : undefined;
    const left = running?.effect?.getComputedTiming();
    const style = container ? getComputedStyle(container) : null;
    const wait =
      left && typeof left.endTime === "number" && typeof left.localTime === "number"
        ? Math.max(0, left.endTime - left.localTime) / 1000
        : style
          ? seconds(style.transitionDuration) + seconds(style.transitionDelay)
          : 0;
    if (container === null || wait === 0) {
      setClosed(true);
      return;
    }
    const done = () => setClosed(true);
    const onEnd = (event: TransitionEvent) => {
      if (event.target === container && event.propertyName === "width") done();
    };
    container.addEventListener("transitionend", onEnd);
    const timer = setTimeout(done, wait * 1000 + 50);
    return () => {
      container.removeEventListener("transitionend", onEnd);
      clearTimeout(timer);
    };
  }, [collapsed]);
  return collapsed && closed;
}

/**
 * The phone's top bar, the app-shell block's `AppShellHeader md:hidden`: the trigger that opens
 * the sidebar's sheet, and the product's name. The trigger is named after what the sidebar lists,
 * and its dot says (in that name) that something inside waits.
 *
 * A page that draws its own header at the top of the page marks it `data-phone-bar` and leaves
 * room at its start (`max-md:ps-11`, or `ps-19` while the trigger has a count, keyed on the same
 * condition): the bar then draws no bar of its own, only the trigger, laid over that header's
 * leading edge, so the phone shows one bar (a chat's title and actions after the trigger) instead
 * of two stacked. With the initial-password banner between them the bar stays a bar, since the
 * page's header is no longer at the top. The trigger stays first in the reading and tab order
 * either way.
 */
function PhoneTopBar({ label, waiting }: { label: string; waiting: number }) {
  return (
    <AppShellHeader className="h-12 gap-2 border-b bg-background px-2 md:hidden in-[[data-slot=sidebar-inset][data-has-phone-bar]:not([data-has-banner])]:absolute in-[[data-slot=sidebar-inset][data-has-phone-bar]:not([data-has-banner])]:start-0 in-[[data-slot=sidebar-inset][data-has-phone-bar]:not([data-has-banner])]:top-0 in-[[data-slot=sidebar-inset][data-has-phone-bar]:not([data-has-banner])]:w-auto in-[[data-slot=sidebar-inset][data-has-phone-bar]:not([data-has-banner])]:border-transparent in-[[data-slot=sidebar-inset][data-has-phone-bar]:not([data-has-banner])]:bg-transparent in-[[data-slot=sidebar-inset][data-has-phone-bar]:not([data-has-banner])]:pe-0">
      <SidebarTrigger aria-label={label} className={cn(waiting > 0 && "w-auto gap-1 px-1.5")}>
        <ControlIcon icon={PanelLeftOpenIcon} />
        {/* Beside the icon: over this small button it would cover it. As wide as "99+" for any
            number, so the title after it keeps its place while the number changes. */}
        {waiting > 0 && <CornerCount count={waiting} className="static min-w-7 anim-fade" />}
      </SidebarTrigger>
      {/* The name fades out as a page's own header takes the bar's place, and back in when it
          goes (`display` waits for the fade: allow-discrete). */}
      <span className="min-w-0 flex-1 truncate text-sm font-medium transition-[opacity,display] transition-discrete duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast) starting:opacity-0 in-[[data-slot=sidebar-inset][data-has-phone-bar]:not([data-has-banner])]:hidden in-[[data-slot=sidebar-inset][data-has-phone-bar]:not([data-has-banner])]:opacity-0">
        {S.appName}
      </span>
    </AppShellHeader>
  );
}
