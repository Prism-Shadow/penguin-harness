/**
 * The built-in browser's toolbar: back, forward, reload (stop while the page loads), Home
 * while a homepage is set, the address bar, the mark of an agent at work while one drives the
 * browser, the load warning while the server gives one, the page size control, and the overflow menu: import from a
 * system browser, clear browsing data, set the homepage, open the page in the system browser,
 * developer tools. Which browser the agents drive is chosen in Settings › Browser, not here.
 *
 * Icon buttons are flat: no fill at rest or on hover, the glyph darkens instead, and each is
 * named by a tooltip below it. The agent mark and the load warning are icons with their tooltip,
 * never a text badge.
 */
import { useState, type ReactNode, type Ref } from "react";

import type { BuiltinBrowserTab } from "@prismshadow/penguin-server/api";
import { CloseIcon, ICONS, WallpaperSurface } from "@prismshadow/penguin-ui";
import {
  AlertTriangleIcon,
  ArrowLeftCenteredIcon,
  ArrowRightIcon,
  BotIcon,
  HouseIcon,
  MoreHorizontalIcon,
  RefreshCwIcon,
} from "@prismshadow/penguin-ui/icons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  ICON_SIZE,
  Tooltip,
} from "@prismshadow/penguin-ui/primitives";
import { S } from "./strings";
import { toneInk } from "@prismshadow/penguin-web-plugin";
import { AddressBar } from "./address-bar";
import type { BrowserActivity } from "./browser-state";

/** A flat icon button of the browser's toolbars, named by its tooltip. */
export function ToolButton({
  label,
  disabled = false,
  tooltipSuppressed = false,
  on = false,
  onClick,
  children,
  ...aria
}: {
  label: string;
  disabled?: boolean;
  tooltipSuppressed?: boolean;
  /** A setting the button stands for is in force: its glyph takes the accent. */
  on?: boolean;
  onClick: () => void;
  children: ReactNode;
  "aria-haspopup"?: "menu";
  "aria-expanded"?: boolean;
  "data-testid"?: string;
}) {
  return (
    <Tooltip label={label} placement="bottom" suppressed={tooltipSuppressed}>
      <button
        type="button"
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
        {...aria}
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-sm transition-colors duration-150 disabled:text-fg-subtle disabled:opacity-60 ${on ? "text-accent" : "text-fg-muted hover:text-fg"}`}
      >
        {children}
      </button>
    </Tooltip>
  );
}

export interface BrowserToolbarProps {
  /** The tab on screen; null with none open (the address bar then opens one). */
  tab: BuiltinBrowserTab | null;
  /** What the address bar shows for it: its page's address, or the one it is opening. */
  address: string;
  /** An agent at work in the browser, if one is. */
  activity: BrowserActivity | null;
  /** The load warning, worded (load.ts), while the server gives one. */
  loadWarning: string | null;
  /** Whether this window hosts the tab's page (DevTools opens on the element). */
  hostsPage: boolean;
  addressRef: Ref<HTMLInputElement>;
  addressPending?: boolean;
  onBack: () => void;
  onForward: () => void;
  onReload: () => void;
  onStop: () => void;
  /** Goes to the homepage; null while none is set, which leaves the button out. */
  onHome: (() => void) | null;
  onNavigate: (url: string) => void;
  onImport: () => void;
  onClearData: () => void;
  onSetHomepage: () => void;
  /** Null when the page is not a web page the system browser could open. */
  onOpenExternal: (() => void) | null;
  onDevTools: () => void;
  /** The page size control (page-size-menu.tsx), before the overflow menu. */
  pageSize?: ReactNode;
}

/** The mark of an agent at work in the browser: an icon in the busy tone, named by its tooltip. */
export function AgentBusyMark({ activity }: { activity: BrowserActivity | null }) {
  if (activity === null) return null;
  // A server newer than this Web App may name an action the dictionary does not know yet;
  // the raw name still says more than nothing.
  const actions = S.builtinBrowser.actions as Record<string, string | undefined>;
  const busyLabel = S.builtinBrowser.agentBusy(actions[activity.action] ?? activity.action);
  return (
    <Tooltip label={busyLabel} placement="bottom">
      <span
        role="img"
        aria-label={busyLabel}
        data-testid="builtin-browser-agent-busy"
        className={`flex h-7 w-7 shrink-0 items-center justify-center ${toneInk.busy}`}
      >
        <BotIcon size={ICON_SIZE.iconButton} />
      </span>
    </Tooltip>
  );
}

export function BrowserToolbar(props: BrowserToolbarProps) {
  const { tab, activity } = props;
  const [menuOpen, setMenuOpen] = useState(false);
  const item = (run: () => void) => () => {
    setMenuOpen(false);
    run();
  };

  return (
    <WallpaperSurface className="flex shrink-0 items-center gap-1 border-b border-line bg-canvas px-2 py-1">
      <ToolButton
        label={S.builtinBrowser.back}
        disabled={tab?.canGoBack !== true}
        onClick={props.onBack}
      >
        <ArrowLeftCenteredIcon size={ICON_SIZE.iconButton} />
      </ToolButton>
      <ToolButton
        label={S.builtinBrowser.forward}
        disabled={tab?.canGoForward !== true}
        onClick={props.onForward}
      >
        <ArrowRightIcon size={ICON_SIZE.iconButton} />
      </ToolButton>
      {tab?.loading === true ? (
        <ToolButton label={S.builtinBrowser.stop} onClick={props.onStop}>
          <CloseIcon size={12} />
        </ToolButton>
      ) : (
        <ToolButton
          label={S.builtinBrowser.reload}
          disabled={tab === null}
          onClick={props.onReload}
        >
          <RefreshCwIcon size={ICON_SIZE.rowLead} />
        </ToolButton>
      )}
      {props.onHome !== null && (
        <ToolButton label={S.builtinBrowser.home} onClick={props.onHome}>
          <HouseIcon size={ICON_SIZE.rowLead} />
        </ToolButton>
      )}
      {/* Keyed by tab: switching tabs drops a half-typed address instead of carrying it over. */}
      <AddressBar
        key={tab?.id ?? "none"}
        url={props.address}
        onNavigate={props.onNavigate}
        inputRef={props.addressRef}
        disabled={props.addressPending ?? false}
      />
      <AgentBusyMark activity={activity} />
      {props.loadWarning !== null && (
        <Tooltip label={props.loadWarning} placement="bottom">
          <span
            role="img"
            aria-label={props.loadWarning}
            data-testid="builtin-browser-load-warning"
            className={`flex h-7 w-7 shrink-0 items-center justify-center ${toneInk.attention}`}
          >
            <AlertTriangleIcon size={ICON_SIZE.iconButton} />
          </span>
        </Tooltip>
      )}
      {props.pageSize}
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger>
          <ToolButton
            label={S.builtinBrowser.more}
            tooltipSuppressed={menuOpen}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(!menuOpen)}
          >
            <MoreHorizontalIcon size={ICON_SIZE.rowLead} filled />
          </ToolButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          portal={{ direction: "down", align: "right" }}
          menuClass="w-56"
          density="sm"
        >
          <DropdownMenuItem glyph={ICONS.download} onSelect={item(props.onImport)}>
            {S.builtinBrowser.importAction}
          </DropdownMenuItem>
          <DropdownMenuItem glyph={ICONS.trash} onSelect={item(props.onClearData)}>
            {S.builtinBrowser.clearDataAction}
          </DropdownMenuItem>
          <DropdownMenuItem glyph={ICONS.house} onSelect={item(props.onSetHomepage)}>
            {S.builtinBrowser.setHomepageAction}
          </DropdownMenuItem>
          {(props.onOpenExternal !== null || props.hostsPage) && <DropdownMenuSeparator />}
          {props.onOpenExternal !== null && (
            <DropdownMenuItem glyph={ICONS.externalLink} onSelect={item(props.onOpenExternal)}>
              {S.builtinBrowser.openExternal}
            </DropdownMenuItem>
          )}
          {props.hostsPage && (
            <DropdownMenuItem glyph={ICONS.angleBrackets} onSelect={item(props.onDevTools)}>
              {S.builtinBrowser.devTools}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </WallpaperSurface>
  );
}
