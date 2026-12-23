import { backgroundStyle, pinnedHeadsRule, useBackground } from "../state/background";
/**
 * The app's layout route, the kit's app-shell block bound to the app's state:
 *
 *   SidebarProvider
 *   └── AppShell
 *       ├── WindowNav            the row's buttons: the sidebar's own and, in the desktop window,
 *       │                        back and forward after the traffic lights (window-chrome.tsx)
 *       └── AppShellBody
 *           ├── ShellCard        the content card's surface, and the fold (shell-fold.tsx)
 *           ├── Sidebar + SidebarResizeHandle
 *           │     one column, open or folded; on a phone, the kit's sheet
 *           └── SidebarInset
 *               ├── AppShellHeader md:hidden   (the phone's way to the sheet)
 *               ├── the notices                (the initial password, the host's suggestion)
 *               ├── ServerAwayNotice           (over the page: PenguinHarness out of reach)
 *               └── the page, its title and actions on the top row
 *
 * One row runs across the top. While the sidebar is open the content card holds the title's part of
 * it; folding slides the card over the sidebar's labels and down behind the title, and nothing on
 * the row or in the icon column moves (window-chrome.css has the rules). The app's keymap owns the
 * fold's shortcut.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { Location } from "react-router";
import type { CSSProperties, ReactNode, RefObject } from "react";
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
import { useCodeFontEarly } from "../lib/code-font";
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
import { ServerAwayNotice } from "./server-away-notice";
import { ProjectConfigNotice, useConfigMended, useConfigNotice } from "./project-config-notice";

import { FindBar } from "../components/find/find-bar";
import { ShellPalette } from "./palette/shell-palette";
import { useDownloadsPalette } from "../components/downloads/downloads-panel";
import { useRouteSidebar } from "../lib/route-sidebar";
import { fadeIn, leaveInPlace, usePresence } from "../lib/swap-fade";
import { ShellCard } from "./shell-fold";
import { useTrafficLightsGrowth, WindowNav } from "./window-chrome";
import { useWindowMaterial } from "./window-material";
import { CornerCount } from "../components/ui/corner-mark";
import { useDesktopMenu } from "./desktop-menu";
import { ControlIcon } from "./sidebar/nav-icon";

/** The pinned sidebar's width until the reader drags its edge. */
const DEFAULT_SIDEBAR_WIDTH = "20rem";
/**
 * The narrowest the reader can drag it: a session row's title floor, two marks and its state
 * still fit (the list drops a marked row's time below 17rem, main-session-row.tsx). A width kept
 * from before this floor is drawn at it. In macOS's window the row over it also holds the traffic
 * lights, the fold control, back and forward side by side; zoomed out, the page's pixels shrink
 * and the lights do not, so the floor grows by what they take more (`useSidebarMinWidth`).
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

function useSidebarMinWidth(): number {
  return SIDEBAR_MIN_WIDTH + Math.ceil(useTrafficLightsGrowth());
}

/** The expanded column's width in px: the dragged width, else the app's own (20rem). */
function expandedSidebarPx(dragged: number | null, min: number): number {
  return Math.max(min, dragged ?? 20 * rootFontPx());
}

/** Whether the open right dock would crowd the chat beside the expanded column (`crowded`: did). */
function dockCrowdsChat(dragged: number | null, min: number, crowded = false): boolean {
  return (
    pinnedSidebarOnScreen() &&
    dock.rightDockCrowdsChat(window.innerWidth - expandedSidebarPx(dragged, min), crowded)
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
function useDockCrowdsChat(dragged: number | null, min: number): Crowding {
  const last = useRef({
    crowds: false,
    held: false,
    atOnce: false,
    instant: dock.instantVersion(),
  });
  /** What the answer was read from, and whether the width that flips it has lasted. */
  const from = useRef({ version: -1, dragged, min, lasted: false });
  const subscribe = useCallback(
    (onChange: () => void) => {
      let timer = 0;
      const resized = () => {
        const { crowds } = last.current;
        if (dockCrowdsChat(dragged, min, crowds) === crowds) {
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
    [dragged, min],
  );
  return useSyncExternalStore(subscribe, () => {
    const version = dock.dockVersion();
    const was = from.current;
    if (!was.lasted && version === was.version && dragged === was.dragged && min === was.min)
      return last.current;
    from.current = { version, dragged, min, lasted: false };
    const crowds = dockCrowdsChat(dragged, min, last.current.crowds);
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
  const recessed = useRouteSidebar()?.recessed === true;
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
  useCodeFontEarly();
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
  // The pinned sidebar's width as the reader dragged its edge (persisted); folding keeps it, so
  // the sidebar comes back at the same width.
  const sidebarWidth = useSidebarWidth();
  const sidebarMin = useSidebarMinWidth();
  // The command palette's way back to a closed download window (the window itself floats in the
  // app's corner column, web-app/corner-stack.tsx).
  useDownloadsPalette();
  // New chat runs from here rather than from the sidebar, so it works with the sidebar's sheet
  // closed. A contributed mode has no development New chat: there it declines, and the browser's
  // own key runs.
  const inDefaultMode = column.inDefaultMode;
  const newChat = drafts.useNewChat();
  useEffect(
    () =>
      onCommand(
        "chat.new",
        () => newChat(),
        () => inDefaultMode,
      ),
    [inDefaultMode, newChat],
  );

  // The macOS material behind the sidebar, where the theme pack asks for it (window-material.ts).
  useWindowMaterial(background.image === null && !fullScreen);
  const menuName = column.listName;
  // The notices lie under the top row, over the page: the page's header keeps their height free
  // under it (window-chrome.css), so the title stays on the row whatever stands below.
  const noticesRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const notices = noticesRef.current;
    const inset = notices?.parentElement;
    if (!notices || !inset || typeof ResizeObserver === "undefined") return;
    let last = 0;
    const observer = new ResizeObserver(() => {
      const height = notices.offsetHeight;
      if (height === last) return;
      last = height;
      if (height === 0) inset.style.removeProperty("--shell-notices");
      else inset.style.setProperty("--shell-notices", `${height}px`);
    });
    observer.observe(notices);
    return () => observer.disconnect();
  }, []);
  const { currentProject } = useProject();
  const configMended = useConfigMended(currentProject);
  const configNotice = useConfigNotice(currentProject);
  const bannerMounted = passwordBannerMounted || configNotice.mounted;
  // The phone's top bar gives its row up as the last notice starts to close, and the notice takes
  // the row's height as the space over it (`closing`, lib/swap-fade.ts): both close as one, and the
  // page does not move a second time once the notice is gone.
  const bannerShown = showPasswordBanner || configNotice.shown;
  const closingBanner = bannerShown
    ? undefined
    : "max-md:in-[[data-slot=sidebar-inset][data-has-phone-bar]]:mt-12";
  // Mirror banner presence onto <html> so view-transition rules do not need :root:has(...).
  useLayoutEffect(() => {
    if (!bannerMounted) return;
    document.documentElement.setAttribute("data-has-shell-banner", "");
    return () => {
      document.documentElement.removeAttribute("data-has-shell-banner");
    };
  }, [bannerMounted]);
  return (
    <FoldingShell
      shellRef={shellRef}
      fullScreen={fullScreen}
      wallpaper={background.image !== null}
      sidebarWidth={sidebarWidth.width}
      sidebarMin={sidebarMin}
      inDefaultMode={inDefaultMode}
    >
      {/* The keyboard's first stop: past the title bar and the sidebar to the page
            (p4-r1-a11y-005). The target is PageArea's <main>. */}
      <AppShellSkipLink target={PAGE_MAIN_ID} />
      {background.image !== null && (
        <>
          <style>{pinnedHeadsRule(background.image, background.settings)}</style>
          <div
            aria-hidden="true"
            data-wallpaper-layer
            className="pointer-events-none absolute inset-0"
            style={backgroundStyle(background.image, background.settings)}
          />
        </>
      )}
      {!fullScreen && <WindowNav />}
      <AppShellBody>
        <ShellCard recessed={recessed} alone={fullScreen} />
        {!fullScreen && (
          <KitSidebar collapsible="icon" layout="expanded">
            <SidebarColumn />
            {/* The rail has no edge to drag, and hides the handle: it stays mounted, since taking
                  it out would restyle the whole column on the press. A double click drops the kept
                  width, so the column follows the app's own again. */}
            <SidebarResizeHandle
              min={sidebarMin}
              max={SIDEBAR_MAX_WIDTH}
              onValueCommitted={sidebarWidth.onChange}
              onReset={() => sidebarWidth.onChange(null)}
            />
          </KitSidebar>
        )}
        {/* Clear over a wallpaper, so the image shows behind the page (the UI package's
              wallpaper rules, keyed on `.ui-shell[data-wallpaper]`, clear the surfaces inside). */}
        <SidebarInset
          render={<div />}
          data-has-banner={bannerShown ? "" : undefined}
          data-phone-count={column.menuNote?.count ? "" : undefined}
          className={cn(
            "min-h-0 overflow-hidden",
            background.image === null ? "bg-background" : "bg-transparent",
          )}
        >
          {/* The outermost menu on a phone: it carries a count for EITHER trail, so its wording
                is the combined one — naming one of two updates would point at the wrong trail.
                Both trails continue inside the sheet's sidebar (the Agents entry, the user row's
                App info entry). */}
          {!fullScreen && (
            <PhoneTopBar
              label={column.menuNote !== null ? `${menuName} · ${column.menuNote.text}` : menuName}
              waiting={column.menuNote?.count ?? 0}
            />
          )}

          {/* Initial-password notice banner (seed/admin-set password): disappears once
                passwordIsInitial clears after a successful change. Hidden in the desktop shell's own
                window — the seed password there is random and never shown, so "change it" is meaningless
                nagging. Permanently dismissible (per-user ui_prefs); only rendered once hydrated
                prefs confirm it was never dismissed, so it does not flash-then-vanish on load. */}
          <div ref={noticesRef} data-shell-notices="" data-beside-sidebar="" className="shrink-0">
            {passwordBannerMounted && (
              <AlertBanner
                ref={passwordBannerRef}
                variant="warning"
                data-banner
                inert={!showPasswordBanner}
                className={closingBanner}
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
              <ProjectConfigNotice
                ref={configNotice.ref}
                pageId={PAGE_MAIN_ID}
                className={closingBanner}
              />
            )}

            {/* The host's suggestion (the desktop shell's penguin install waiting for permission). */}
            <HostCommandNotice />
          </div>

          {/* PenguinHarness itself out of reach: it lies over the page and moves nothing. */}
          <ServerAwayNotice />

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
    </FoldingShell>
  );
}

/**
 * The shell's box and the sidebar's state: open, folded to its rail, or stepped to it beside a
 * dock. The state lives here, under everything it holds, so that folding renders this component
 * and the few parts that read the state, never the page or the sidebar's lists.
 */
function FoldingShell({
  shellRef,
  fullScreen,
  wallpaper,
  sidebarWidth,
  sidebarMin,
  inDefaultMode,
  children,
}: {
  shellRef: RefObject<HTMLDivElement | null>;
  fullScreen: boolean;
  wallpaper: boolean;
  /** The width the reader dragged the sidebar to, or null for the app's own. */
  sidebarWidth: number | null;
  /** The narrowest it is drawn, in px. */
  sidebarMin: number;
  /** The sidebar's default mode is current: its New chat and session search are on screen. */
  inDefaultMode: boolean;
  children: ReactNode;
}) {
  // Desktop sidebar collapse (persisted): collapsed state leaves a narrow rail to expand from.
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem("penguin.sidebarCollapsed") === "1",
  );
  // Decision DD: while a right dock would leave the chat under its reading width beside the
  // expanded column, the column steps to its rail, and comes back when the dock closes. The step is
  // never persisted, so the stored preference stays the reader's own. A reader who unfolds the
  // column beside the dock holds both open in that conversation (`held`) until the dock closes:
  // back there the column stands as it is, and does not step.
  const crowding = useDockCrowdsChat(sidebarWidth, sidebarMin);
  const dockCrowds = crowding.crowds;
  const [fold, setFold] = useState({
    collapsed: collapsed || (dockCrowds && !crowding.held),
    crowding,
    atOnce: false,
  });
  const stepped = dockCrowds && !collapsed && !(crowding.held && !fold.collapsed);
  // A page without a dock brings the column back in its first frame, and not before: while the
  // conversation on screen stands in for the next one, the rail stands too, and the next one is
  // laid out for the column (`data-column-next`, window-chrome.css). Every other fold has its
  // motion.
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
    const crowds = dockCrowdsChat(sidebarWidth, sidebarMin);
    // Brought back with the same margin, or the next pixel would fold the column for it.
    const fits = pinnedSidebarOnScreen() && !dockCrowdsChat(sidebarWidth, sidebarMin, true);
    return { folds: crowds && !shownCollapsed && !dock.areBothHeld(), fits };
  };
  const room = useRef(askRoom);
  room.current = askRoom;
  useEffect(() => dock.keepDockBack(() => room.current()), []);
  // The reader's fold control acts on what they see: from a stepped rail it unfolds; otherwise it
  // flips the stored preference.
  const toggleShown = useCallback(() => {
    dock.holdBoth(shownCollapsed && dockCrowds);
    if (dockCrowds) setFold((now) => ({ ...now, collapsed: !shownCollapsed, atOnce: false }));
    if (stepped) return;
    setCollapsed((v) => {
      const next = !v;
      localStorage.setItem("penguin.sidebarCollapsed", next ? "1" : "0");
      return next;
    });
  }, [dockCrowds, shownCollapsed, stepped]);
  // The fold's commands. Each is there only while its effect can be seen: the pinned sidebar exists
  // only from the `md` breakpoint up (below it the drawer's own sidebar answers while open), and a
  // contributed mode has no session search.
  // That search is the column's own field: with the sidebar folded the command unfolds it first,
  // then declines so the column's handler opens the field in the same commit.
  useEffect(() => {
    const offs = [
      onCommand("sidebar.toggle", toggleShown, pinnedSidebarOnScreen),
      onCommand(
        "sessions.search",
        () => {
          toggleShown();
          return false;
        },
        () => inDefaultMode && pinnedSidebarOnScreen() && shownCollapsed,
      ),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, [shownCollapsed, inDefaultMode, toggleShown]);
  return (
    <SidebarProvider
      open={!shownCollapsed}
      onOpenChange={useCallback(
        (open: boolean) => {
          if (open === shownCollapsed) toggleShown();
        },
        [shownCollapsed, toggleShown],
      )}
      // The app's keymap owns the toggle (`sidebar.toggle`), rebindable like every command.
      keyboardShortcut={false}
      // The width the reader dragged it to, else the app's own: wider than the kit's 16rem, so a
      // conversation's title in the Session list keeps its words beside its marks and its age.
      // The rail is a row's height (6.5 units) between the column's padding (2 each side), so a
      // folded row is a square around its icon, in the theme pack's spacing unit like the rest.
      style={
        {
          "--sidebar-width":
            sidebarWidth === null
              ? `max(${DEFAULT_SIDEBAR_WIDTH}, ${sidebarMin}px)`
              : `${Math.max(sidebarMin, sidebarWidth)}px`,
          "--sidebar-width-icon": "calc(var(--spacing) * 10.5)",
        } as CSSProperties
      }
    >
      {/* The window is the chrome plane and the page a sheet laid on it (DESIGN.md §Elevation);
          over a wallpaper the image is the window, so the page stays flat on it. */}
      <AppShell
        ref={shellRef}
        className="ui-shell"
        variant={wallpaper ? "flat" : "sheet"}
        data-sidebar={fullScreen ? "none" : shownCollapsed ? "collapsed" : "expanded"}
        {...(wallpaper ? { "data-wallpaper": "" } : {})}
        {...(waits ? { "data-column-next": "" } : {})}
        {...(fold.atOnce ? { "data-column-at-once": "" } : {})}
      >
        {children}
      </AppShell>
    </SidebarProvider>
  );
}

/**
 * What the kit's Sidebar holds: one column in every state. On a phone (its sheet) it closes the
 * sheet as a row is followed; from `md` up its rows stay the same elements in the same places,
 * open and folded (web-app/sidebar/fold-row.tsx).
 */
function SidebarColumn() {
  const { sidebar } = webAppDeps.useDeps();
  const { isMobile, setOpenMobile } = useSidebar();
  // One element at every fold: this reads the sidebar's state for the phone's sheet alone, and
  // folding must not render the lists again.
  const column = useMemo(() => <sidebar.Column />, [sidebar]);
  if (isMobile) return <sidebar.Column onNavigate={() => setOpenMobile(false)} />;
  return (
    // The kit's own icon layout stands down: folding is the card passing over this column.
    <div data-sidebar-layout="expanded" className="flex min-h-0 flex-1 flex-col">
      {column}
    </div>
  );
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
