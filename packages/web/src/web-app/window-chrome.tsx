/**
 * The desktop window's chrome as the page draws it, from the shell's bridge (lib/window-bridge.ts).
 * Without the bridge — a browser, or an older desktop shell — everything here renders nothing and
 * changes nothing.
 *
 * There is no band across the window's top: the window's top row is the page's own. Its height is
 * the window edge's gap above the content pane plus a pane header (`--window-top-row`, styles.css),
 * the same row the content pane's header fills, and the window drags by it.
 *
 * - `WindowChrome`, mounted once beside the router, is what makes the page the top row's owner: it
 *   sets `data-window-controls` (and the platform) on <html>, which tells the shell to withdraw its
 *   fallback band, on macOS it sets the traffic lights' room beside it, which follows the page's
 *   zoom, and on Windows and Linux it draws minimize, maximize or restore and close at the
 *   row's right end (the kit's `TitleBarControls`, pinned to the window's corner). It sits outside
 *   every route so the sign-in page and a full-page Workbench have the buttons too, and a crashed
 *   page cannot take them away.
 * - `WindowNav` is the app window's controls in that row: the `SidebarTrigger` (the sidebar then
 *   carries no fold button of its own), back and forward through the window's history (each live
 *   only when there is somewhere to go), after the traffic lights' inset on macOS. It is pinned to
 *   the window's top start corner, so folding and unfolding the sidebar under it moves none of
 *   them; the sidebar's top row keeps it room (app-layout.tsx), and while the sidebar is a rail the
 *   content pane's header keeps room for it instead (`--window-row-inset-start`). It tells the
 *   shell where the row's centre is, so the traffic lights sit on the same line as its buttons.
 */
import { useLayoutEffect, useRef } from "react";
import { useNavigate } from "react-router";
import {
  Button,
  SidebarTrigger,
  TitleBarControl,
  TitleBarControls,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useSidebar,
} from "@prismshadow/penguin-kit";
import type { KubaiIconComponent } from "kubai-icons-react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
} from "kubai-icons-react/line";
import { S } from "../lib/strings";
import {
  useHistoryReach,
  useWindowMaximized,
  useWindowZoom,
  windowBridge,
} from "../lib/window-bridge";
import type { WindowBridge } from "../lib/window-bridge";
import { CommandKbd } from "../components/ui/chord-kbd";
import { ControlIcon } from "./sidebar/nav-icon";

/** The kit's name for the platform the bridge reports. */
export function kitPlatform(platform: string): "mac" | "windows" | "linux" {
  return platform === "darwin" ? "mac" : platform === "win32" ? "windows" : "linux";
}

/**
 * What the traffic lights take of the row's start, in the window's points: their 16pt inset
 * (title-bar.ts), their span, which is 60pt on macOS 27, and what is left as a gap.
 */
const TRAFFIC_LIGHTS_ROOM = 80;

/**
 * The same in the page's own pixels: the system draws the lights at one size whatever the page's
 * zoom, so a page at half its size leaves them twice as many. 0 where there are none.
 */
export function useTrafficLightsRoom(): number {
  const bridge = windowBridge();
  const zoom = useWindowZoom(bridge);
  return bridge?.platform === "darwin" ? TRAFFIC_LIGHTS_ROOM / zoom : 0;
}

/** How much more of the row that is than at the page's own size, for what has to hold the row. */
export function useTrafficLightsGrowth(): number {
  return Math.max(0, useTrafficLightsRoom() - TRAFFIC_LIGHTS_ROOM);
}

export function WindowChrome() {
  const bridge = windowBridge();
  const room = useTrafficLightsRoom();
  useLayoutEffect(() => {
    const { style } = document.documentElement;
    if (room > 0) style.setProperty("--window-lights-room", `${room}px`);
    return () => {
      style.removeProperty("--window-lights-room");
    };
  }, [room]);
  useLayoutEffect(() => {
    if (bridge === null) return;
    const root = document.documentElement;
    root.setAttribute("data-window-controls", "");
    root.setAttribute("data-window-platform", kitPlatform(bridge.platform));
    return () => {
      root.removeAttribute("data-window-controls");
      root.removeAttribute("data-window-platform");
    };
  }, [bridge]);
  if (bridge === null || bridge.platform === "darwin") return null;
  return <WindowButtons bridge={bridge} />;
}

/**
 * Minimize, maximize or restore, and close, pinned to the window's corner above every page. Each
 * box runs from the window's top edge down the whole row, its glyph on the content header's line;
 * Linux's round buttons sit on that line whole.
 */
function WindowButtons({ bridge }: { bridge: WindowBridge }) {
  const maximized = useWindowMaximized(bridge);
  const middle = maximized ? "restore" : "maximize";
  const platform = kitPlatform(bridge.platform);
  const onHeaderLine = platform === "linux" ? "mt-(--window-top-gap)" : "pt-(--window-top-gap)";
  return (
    <TitleBarControls
      platform={platform}
      className="fixed end-0 top-0 z-window-controls h-(--window-top-row)"
    >
      <TitleBarControl
        className={onHeaderLine}
        action="minimize"
        aria-label={S.window.minimize}
        title={S.window.minimize}
        onClick={() => bridge.minimize()}
      />
      <TitleBarControl
        className={onHeaderLine}
        action={middle}
        aria-label={S.window[middle]}
        title={S.window[middle]}
        onClick={() => bridge.toggleMaximize()}
      />
      <TitleBarControl
        className={onHeaderLine}
        action="close"
        aria-label={S.window.close}
        title={S.window.close}
        onClick={() => bridge.close()}
      />
    </TitleBarControls>
  );
}

/** Back or forward: an icon button named by its tooltip. */
function HistoryButton({
  label,
  icon,
  disabled,
  onClick,
}: {
  label: string;
  icon: KubaiIconComponent;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            disabled={disabled}
            onClick={onClick}
          />
        }
      >
        <ControlIcon icon={icon} />
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * The sidebar's one fold control: the kit's `SidebarTrigger`, named for what it will do, its
 * shortcut beside the name in the tooltip. The window's top row's, the browser sidebar's and the
 * rail's are this same control.
 */
export function SidebarToggle({
  className,
  side = "bottom",
}: {
  className?: string;
  side?: "bottom" | "right";
}) {
  const { state } = useSidebar();
  const collapsed = state === "collapsed";
  const label = collapsed ? S.nav.expandSidebar : S.nav.collapseSidebar;
  return (
    <Tooltip>
      <TooltipTrigger render={<SidebarTrigger aria-label={label} className={className} />}>
        <ControlIcon icon={collapsed ? PanelLeftOpenIcon : PanelLeftCloseIcon} />
      </TooltipTrigger>
      <TooltipContent side={side}>
        {label} <CommandKbd id="sidebar.toggle" />
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * Tells the shell where the top row's centre is, measured on `ref`'s element, whenever the row
 * changes height (the theme pack's spacing, the text size): the traffic lights follow it.
 */
function useTrafficLightsOn(ref: React.RefObject<HTMLElement | null>, bridge: WindowBridge) {
  useLayoutEffect(() => {
    const element = ref.current;
    const place = bridge.placeWindowButtons;
    if (element === null || place === undefined || bridge.platform !== "darwin") return;
    let last = Number.NaN;
    const measure = () => {
      const box = element.getBoundingClientRect();
      if (box.height === 0) return;
      const center = box.top + box.height / 2;
      if (Math.abs(center - last) < 0.5) return;
      last = center;
      place.call(bridge, center);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, bridge]);
}

/**
 * WindowNav's buttons given back to the pointer: a no-drag strip over them, rendered as the
 * shell's last child so it comes after every drag region (window-chrome.css says why). Mounted
 * wherever WindowNav is.
 */
export function WindowNavHole() {
  return <div aria-hidden="true" data-slot="window-nav-hole" className="window-nav-hole" />;
}

export function WindowNav() {
  const bridge = windowBridge();
  const navigate = useNavigate();
  const reach = useHistoryReach();
  // The row's button line: its box is the pane header's height under the window edge's gap, so
  // its centre is the content header's centre.
  const line = useRef<HTMLDivElement>(null);
  useTrafficLightsOn(line, bridge!);
  return (
    <div
      data-slot="window-nav"
      data-window-drag
      className="pointer-events-none fixed start-0 top-0 z-window-overlay flex h-(--window-top-row) pt-(--window-top-gap)"
    >
      <div
        ref={line}
        className="pointer-events-auto flex h-(--pane-header-height) items-center gap-1 ps-(--window-nav-start)"
      >
        {/* Below `md` the sidebar is a sheet opened from the phone bar's own trigger, which keeps
            room for this row; the fold control has nothing to fold there. */}
        <SidebarToggle className="max-md:hidden" />
        <HistoryButton
          label={S.nav.back}
          icon={ArrowLeftIcon}
          disabled={!reach.back}
          onClick={() => void navigate(-1)}
        />
        <HistoryButton
          label={S.nav.forward}
          icon={ArrowRightIcon}
          disabled={!reach.forward}
          onClick={() => void navigate(1)}
        />
      </div>
    </div>
  );
}
