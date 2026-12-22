/**
 * The desktop window's chrome as the page draws it, from the shell's bridge (lib/window-bridge.ts).
 * Without the bridge — a browser, or an older desktop shell — everything here renders nothing and
 * changes nothing.
 *
 * - `WindowChrome`, mounted once beside the router, makes the page the owner of the window's top
 *   row: it sets `data-window-controls` (and the platform) on <html>, which tells the shell to
 *   withdraw its fallback band, and on Windows and Linux it draws minimize, maximize or restore
 *   and close at the row's end (the kit's `TitleBarControls`, pinned to the window's corner). It
 *   sits outside every route so the sign-in page and a full-page Workbench have the buttons too,
 *   and a crashed page cannot take them away.
 * - `WindowNav` is the window's navigation cluster: the traffic lights' inset on macOS, the
 *   `SidebarTrigger` (the sidebar then carries no fold button of its own), back and forward
 *   through the window's history (each live only when there is somewhere to go). It is a strip on
 *   the chrome plane that no pane lies under or over (window-chrome.css): while the sidebar is
 *   open it is the sidebar's first row, as wide as the sidebar, with the content pane beside it;
 *   while the sidebar is a rail it runs the window's width as a title strip, with the rail and
 *   the content pane below it. The cluster keeps its window coordinates in both states: only the
 *   surfaces around it move. It tells the shell where its centre is, so the traffic lights sit on
 *   its line.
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
import { useHistoryReach, useWindowMaximized, windowBridge } from "../lib/window-bridge";
import type { WindowBridge } from "../lib/window-bridge";
import { CommandKbd } from "../components/ui/chord-kbd";
import { ControlIcon } from "./sidebar/nav-icon";

/** The kit's name for the platform the bridge reports. */
export function kitPlatform(platform: string): "mac" | "windows" | "linux" {
  return platform === "darwin" ? "mac" : platform === "win32" ? "windows" : "linux";
}

export function WindowChrome() {
  const bridge = windowBridge();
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
 * box runs from the window's top edge down the whole row, its glyph on the content header's line.
 */
function WindowButtons({ bridge }: { bridge: WindowBridge }) {
  const maximized = useWindowMaximized(bridge);
  const middle = maximized ? "restore" : "maximize";
  const onHeaderLine = "pt-(--window-top-gap)";
  return (
    <TitleBarControls
      platform={kitPlatform(bridge.platform)}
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
 * shortcut beside the name in the tooltip. The window strip's, the browser sidebar's and the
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
      <TooltipTrigger
        render={
          // A toggle, not an open menu: no fill at rest while the sidebar is open.
          <SidebarTrigger
            aria-label={label}
            className={`not-hover:aria-expanded:bg-transparent ${className ?? ""}`}
          />
        }
      >
        <ControlIcon icon={collapsed ? PanelLeftOpenIcon : PanelLeftCloseIcon} />
      </TooltipTrigger>
      <TooltipContent side={side}>
        {label} <CommandKbd id="sidebar.toggle" />
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * Tells the shell where the cluster's centre is, measured on `ref`'s element, whenever its line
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

export function WindowNav() {
  const bridge = windowBridge();
  const navigate = useNavigate();
  const reach = useHistoryReach();
  const { state } = useSidebar();
  // The cluster's line: a pane header's height under the window edge's gap, so its centre is the
  // content header's centre while the sidebar is open.
  const line = useRef<HTMLDivElement>(null);
  useTrafficLightsOn(line, bridge!);
  return (
    <div data-slot="window-nav" data-window-drag data-state={state} className="window-strip">
      <div ref={line} className="window-strip-line flex items-center gap-1">
        {/* Below `md` the sidebar is a sheet opened from the phone bar's own trigger; the fold
            control has nothing to fold there. */}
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
