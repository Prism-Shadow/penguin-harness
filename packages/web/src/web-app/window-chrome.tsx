/**
 * The desktop window's chrome as the page draws it, from the shell's bridge (lib/window-bridge.ts).
 * Without the bridge — a browser, or an older desktop shell — both render nothing and change
 * nothing.
 *
 * - `WindowChrome`, mounted once beside the router, is what makes the page the band's owner: it
 *   sets the band's height (`--window-band-height`: the Window Controls Overlay's on macOS, the
 *   bridge's where there is none) and `data-window-controls` on <html>, which tells the shell to
 *   withdraw its fallback band, and on Windows and Linux it draws minimize, maximize or restore and
 *   close at the band's end (the kit's `TitleBarControls`, pinned to the window's corner). It sits
 *   outside every route so the sign-in page and a full-page Workbench have the buttons too, and a
 *   crashed page cannot take them away.
 * - `AppTitleBar` is the app window's band, the kit's `TitleBar` as the kit's app-shell block draws
 *   it: the `SidebarTrigger` (the sidebar then carries no fold button of its own), back and
 *   forward through the window's history (each live only when there is somewhere to go), and the
 *   window's title. On Windows and Linux the bar keeps its end clear for the buttons above
 *   (`reserveControls`); macOS draws its own traffic lights at the start.
 */
import { useLayoutEffect } from "react";
import { useNavigate } from "react-router";
import {
  Button,
  SidebarTrigger,
  TitleBar,
  TitleBarControl,
  TitleBarControls,
  TitleBarTitle,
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
function kitPlatform(platform: string): "mac" | "windows" | "linux" {
  return platform === "darwin" ? "mac" : platform === "win32" ? "windows" : "linux";
}

export function WindowChrome() {
  const bridge = windowBridge();
  useLayoutEffect(() => {
    if (bridge === null) return;
    const root = document.documentElement;
    root.style.setProperty(
      "--window-band-height",
      `env(titlebar-area-height, ${bridge.bandHeight}px)`,
    );
    root.setAttribute("data-window-controls", "");
    return () => {
      root.style.removeProperty("--window-band-height");
      root.removeAttribute("data-window-controls");
    };
  }, [bridge]);
  if (bridge === null || bridge.platform === "darwin") return null;
  return <WindowButtons bridge={bridge} />;
}

/** Minimize, maximize or restore, and close, pinned to the window's corner above every page. */
function WindowButtons({ bridge }: { bridge: WindowBridge }) {
  const maximized = useWindowMaximized(bridge);
  const middle = maximized ? "restore" : "maximize";
  return (
    <TitleBarControls
      platform={kitPlatform(bridge.platform)}
      className="fixed end-0 top-0 h-(--window-band-height)"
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
 * shortcut beside the name in the tooltip. The band's, the browser sidebar's and the rail's are
 * this same control.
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

export function AppTitleBar() {
  const navigate = useNavigate();
  const reach = useHistoryReach();
  const platform = kitPlatform(windowBridge()?.platform ?? "darwin");
  return (
    <TitleBar
      platform={platform}
      reserveControls={platform !== "mac"}
      className="gap-1"
      // The band is as tall as the shell says (the bridge's height where the system has no
      // Window Controls Overlay to measure).
      style={{ ["--title-bar-height" as string]: "var(--window-band-height, 2.5rem)" }}
    >
      {/* The sidebar is pinned only from `md` up; below it the phone bar's trigger opens the
          sheet instead, so this one would have nothing to fold. */}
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
      {/* Centred on the whole band, not on what the traffic lights and the buttons leave. */}
      <TitleBarTitle align="center" className="text-muted-foreground">
        {S.appName}
      </TitleBarTitle>
    </TitleBar>
  );
}
