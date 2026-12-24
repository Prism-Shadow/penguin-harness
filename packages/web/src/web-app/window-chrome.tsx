/**
 * The buttons at both ends of the window's top row, and the desktop window's chrome as the page
 * draws it, from the shell's bridge (lib/window-bridge.ts).
 *
 * - `WindowChrome`, mounted once beside the router, makes the page the owner of the window's top
 *   row: it sets `data-window-controls` (and the platform) on <html>, which tells the shell to
 *   withdraw its fallback band. On Windows and Linux it draws minimize, maximize or restore and
 *   close at the row's end (the kit's `TitleBarControls`, pinned to the window's corner). On macOS
 *   it tells the shell where the row's line is, so the traffic lights sit on it, and sets the room
 *   the row leaves them, which follows the page's zoom. It sits outside every route so the sign-in
 *   page and a full-page Workbench have the buttons too, and a crashed page cannot take them away.
 *   Without the bridge (a browser, or an older desktop shell) it renders nothing.
 * - `WindowNav` is the row's start (window-chrome.css): the sidebar's one fold control and, in the
 *   desktop window, back and forward through its history (each live only when there is somewhere to
 *   go) after the traffic lights' room on macOS. The page's title and actions follow on the same
 *   row. Nothing here moves with the fold.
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
import { ArrowLeftIcon, ArrowRightIcon, PanelRightIcon, SearchIcon } from "kubai-icons-react/line";
import { S } from "../lib/strings";
import {
  useHistoryReach,
  useWindowMaximized,
  useWindowZoom,
  windowBridge,
} from "../lib/window-bridge";
import type { WindowBridge } from "../lib/window-bridge";
import { CommandKbd } from "../components/ui/chord-kbd";
import { CornerDot } from "../components/ui/corner-mark";
import { openPalette } from "../lib/palette/palette-store";
import type { NavNote } from "../lib/nav-note";
import { ControlIcon } from "./sidebar/nav-icon";

/** The kit's name for the platform the bridge reports. */
export function kitPlatform(platform: string): "mac" | "windows" | "linux" {
  return platform === "darwin" ? "mac" : platform === "win32" ? "windows" : "linux";
}

/**
 * Where the traffic lights end on the row, in the window's points: their 16pt inset (title-bar.ts)
 * and their span, which is 60pt on macOS 27.
 */
const TRAFFIC_LIGHTS_END = 76;

/**
 * The gap after them: as many of the window's points, and never fewer of the page's pixels. The
 * first button's drawing then stands some 22 from the last light, as in the system's own windows.
 */
const TRAFFIC_LIGHTS_GAP = 17;

/**
 * The room the row leaves them at its start, in the page's own pixels: the system draws the lights
 * at one size whatever the page's zoom, so a page at half its size leaves them twice as many. 0
 * where there are none.
 */
export function useTrafficLightsRoom(): number {
  const bridge = windowBridge();
  const zoom = useWindowZoom(bridge);
  if (bridge?.platform !== "darwin") return 0;
  return TRAFFIC_LIGHTS_END / zoom + TRAFFIC_LIGHTS_GAP * Math.max(1, 1 / zoom);
}

/** How much more of the row that is than at the page's own size, for what has to hold the row. */
export function useTrafficLightsGrowth(): number {
  return Math.max(0, useTrafficLightsRoom() - TRAFFIC_LIGHTS_END - TRAFFIC_LIGHTS_GAP);
}

/**
 * Tells the shell where the row's line is: the height of `ref`'s element, now and whenever it
 * changes (the theme pack's spacing, the text size, the gap a phone-width window drops). Whatever
 * page is on screen, one that draws no buttons on the row included, the lights follow it.
 */
function useTrafficLightsOn(ref: React.RefObject<HTMLElement | null>, bridge: WindowBridge | null) {
  useLayoutEffect(() => {
    const element = ref.current;
    const place = bridge?.placeWindowButtons;
    if (element === null || place === undefined) return;
    let last = 0;
    const measure = () => {
      const { height } = element.getBoundingClientRect();
      if (height === 0 || height === last) return;
      last = height;
      place.call(bridge, height);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, bridge]);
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
  const line = useRef<HTMLDivElement>(null);
  useTrafficLightsOn(line, bridge);
  if (bridge === null) return null;
  // As tall as the row's line lies deep (window-chrome.css).
  if (bridge.platform === "darwin")
    return (
      <div ref={line} aria-hidden="true" data-slot="window-row-line" className="window-row-line" />
    );
  return <WindowButtons bridge={bridge} />;
}

/**
 * Minimize, maximize or restore, and close, pinned to the window's corner above every page, their
 * glyphs on the content header's line. On Windows each box is as tall as the row; on Linux
 * each is a round button on its line.
 */
function WindowButtons({ bridge }: { bridge: WindowBridge }) {
  const maximized = useWindowMaximized(bridge);
  const middle = maximized ? "restore" : "maximize";
  const platform = kitPlatform(bridge.platform);
  return (
    <TitleBarControls
      platform={platform}
      className="fixed end-0 top-0 z-window-controls h-(--window-top-row)"
    >
      <TitleBarControl
        action="minimize"
        aria-label={S.window.minimize}
        title={S.window.minimize}
        onClick={() => bridge.minimize()}
      />
      <TitleBarControl
        action={middle}
        aria-label={S.window[middle]}
        title={S.window[middle]}
        onClick={() => bridge.toggleMaximize()}
      />
      <TitleBarControl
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
 * shortcut beside the name in the tooltip. Its drawing is the same in both states.
 */
function SidebarToggle({ note }: { note: NavNote | null }) {
  const { state } = useSidebar();
  const collapsed = state === "collapsed";
  const waits = collapsed ? note : null;
  const action = collapsed ? S.nav.expandSidebar : S.nav.collapseSidebar;
  const label = waits === null ? action : `${action} · ${waits.text}`;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          // A toggle, not an open menu: no fill at rest while the sidebar is open.
          <SidebarTrigger
            aria-label={label}
            data-sidebar-toggle=""
            className="relative not-hover:aria-expanded:bg-transparent"
          />
        }
      >
        {/* The set has the plain panel on the right only: mirrored, it is the sidebar's. */}
        <ControlIcon icon={PanelRightIcon} style={{ scale: "-1 1" }} />
        {waits !== null && (
          // On the button's corner: over the icon it would hide what the button is.
          <span className="absolute -inset-0.5">
            <CornerDot />
          </span>
        )}
      </TooltipTrigger>
      <TooltipContent side="bottom">
        {label} <CommandKbd id="sidebar.toggle" />
      </TooltipContent>
    </Tooltip>
  );
}

/** The app's one search: the palette, open on everything. */
function SearchButton() {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={S.nav.search}
            aria-haspopup="dialog"
            onClick={() => openPalette()}
          />
        }
      >
        <ControlIcon icon={SearchIcon} />
      </TooltipTrigger>
      <TooltipContent side="bottom">
        {S.nav.search} <CommandKbd id="search.open" />
      </TooltipContent>
    </Tooltip>
  );
}

/** `note`: what waits in the sidebar, which its button says while the sidebar is hidden. */
export function WindowNav({ note }: { note: NavNote | null }) {
  const bridge = windowBridge();
  const navigate = useNavigate();
  const reach = useHistoryReach();
  return (
    <div
      data-slot="window-nav"
      className="shell-nav"
      {...(bridge === null ? {} : { "data-window-drag": "" })}
    >
      <div className="shell-nav-line">
        <SidebarToggle note={note} />
        {bridge !== null && (
          <>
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
          </>
        )}
        <SearchButton />
      </div>
    </div>
  );
}
