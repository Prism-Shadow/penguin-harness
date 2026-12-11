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
 * - `AppTitleBar` is the app window's band, the kit's `TitleBar`: the sidebar toggle (the same
 *   action as the sidebar's fold button, which the window then leaves out), and back and forward
 *   through the window's history, each available only when there is somewhere to go.
 */
import { useLayoutEffect } from "react";
import { useNavigate } from "react-router";
import {
  Button,
  TitleBar,
  TitleBarControl,
  TitleBarControls,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import type { KubaiIconComponent } from "kubai-icons-react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
} from "kubai-icons-react/line";
import { S } from "../lib/strings";
import { useShortcutTitle } from "../lib/shortcuts/use-keymap";
import { useHistoryReach, useWindowMaximized, windowBridge } from "../lib/window-bridge";
import type { WindowBridge } from "../lib/window-bridge";
import { ControlIcon } from "./sidebar/nav-icon";

/** The kit's name for the platform the bridge reports. */
function kitPlatform(platform: string): "mac" | "windows" | "linux" {
  return platform === "darwin" ? "mac" : platform === "win32" ? "windows" : "linux";
}

/**
 * How much of the band's end the window's own buttons take, which the app's band then keeps
 * clear: three 46px boxes on Windows, three round 24px buttons on Linux.
 */
const CONTROLS_RESERVE: Readonly<Record<string, string>> = {
  windows: "138px",
  linux: "7rem",
};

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

function WindowButtons({ bridge }: { bridge: WindowBridge }) {
  const maximized = useWindowMaximized(bridge);
  const platform = kitPlatform(bridge.platform);
  const middle = maximized ? "restore" : "maximize";
  return (
    <TitleBarControls
      data-platform={platform}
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

/** One of the band's icon buttons: its name, and the hint (the name and any shortcut). */
function BandButton({
  label,
  hint = label,
  icon,
  disabled,
  onClick,
  className,
}: {
  label: string;
  hint?: string;
  icon: KubaiIconComponent;
  disabled?: boolean;
  onClick: () => void;
  className?: string;
}) {
  const button = (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={className}
    />
  );
  return (
    <Tooltip>
      <TooltipTrigger render={button}>
        <ControlIcon icon={icon} />
      </TooltipTrigger>
      <TooltipContent side="bottom">{hint}</TooltipContent>
    </Tooltip>
  );
}

export function AppTitleBar({
  sidebarCollapsed,
  onToggleSidebar,
}: {
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
}) {
  const navigate = useNavigate();
  const reach = useHistoryReach();
  const bridge = windowBridge();
  const platform = kitPlatform(bridge?.platform ?? "darwin");
  const toggleLabel = sidebarCollapsed ? S.nav.expandSidebar : S.nav.collapseSidebar;
  const toggleTitle = useShortcutTitle(toggleLabel, "sidebar.toggle");
  return (
    <TitleBar
      platform={platform}
      className="h-(--title-bar-height) shrink-0"
      style={{
        ["--title-bar-height" as string]: "var(--window-band-height, 2.5rem)",
        ...(CONTROLS_RESERVE[platform] !== undefined
          ? { paddingInlineEnd: CONTROLS_RESERVE[platform] }
          : {}),
      }}
    >
      {/* The sidebar is pinned only from `md` up; below it the phone bar's button opens the
          sheet instead, so the toggle would have nothing to fold. */}
      <BandButton
        label={toggleLabel}
        hint={toggleTitle}
        icon={sidebarCollapsed ? PanelLeftOpenIcon : PanelLeftCloseIcon}
        onClick={onToggleSidebar}
        className="max-md:hidden"
      />
      <BandButton
        label={S.nav.back}
        icon={ArrowLeftIcon}
        disabled={!reach.back}
        onClick={() => void navigate(-1)}
      />
      <BandButton
        label={S.nav.forward}
        icon={ArrowRightIcon}
        disabled={!reach.forward}
        onClick={() => void navigate(1)}
      />
    </TitleBar>
  );
}
