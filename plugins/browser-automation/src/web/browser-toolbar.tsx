/**
 * The built-in browser's toolbar: back, forward, reload (stop while the page loads), Home while a
 * homepage is set, the address bar, the load warning while the server gives one, the page size
 * control, and the overflow menu: import from a system browser, clear browsing data, set the
 * homepage, open the page in the system browser, developer tools. Which browser the agents drive
 * is chosen in Settings › Browser. An agent at work, "Take control" and "Hand back to Agent" are
 * on the operation bar floating over the page (driving-bar.tsx), not on it; once the user closes
 * that bar, its mark stands here before the load warning and brings it back.
 *
 * Kit parts: ghost icon `Button`s, each named by its `Tooltip`; the address bar's `Combobox`; a
 * `DropdownMenu` for the overflow. The load warning is an icon with its tooltip, never a text
 * badge.
 */
import type { ReactNode, Ref } from "react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BotIcon,
  CodeIcon,
  DownloadIcon,
  EllipsisIcon,
  ExternalLinkIcon,
  HouseIcon,
  RotateCwIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import type { BuiltinBrowserTab } from "@prismshadow/penguin-server/api";
import {
  Button,
  DockSubBar,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  StatusIcon,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { S } from "./strings";
import { AddressBar } from "./address-bar";
import type { BrowserActivity } from "./browser-state";

/** A ghost icon button of the browser's toolbars, named by its tooltip. */
export function ToolButton({
  label,
  disabled = false,
  ink,
  onClick,
  children,
  ...rest
}: {
  label: string;
  disabled?: boolean;
  /** A status the button stands for: its glyph takes that tone's ink (`toneInk`) at rest. */
  ink?: string;
  onClick?: () => void;
  children: ReactNode;
  "data-testid"?: string;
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
            className={ink}
            {...rest}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** A toolbar mark that is not a control: an icon named by its tooltip. */
export function ToolMark({
  label,
  testId,
  children,
}: {
  label: string;
  testId: string;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            role="img"
            aria-label={label}
            data-testid={testId}
            className="flex size-8 shrink-0 items-center justify-center"
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export interface BrowserToolbarProps {
  /** The tab on screen; null with none open (the address bar then opens one). */
  tab: BuiltinBrowserTab | null;
  /** What the address bar shows for it: its page's address, or the one it is opening. */
  address: string;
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
  /** The closed operation bar's mark (driving-bar.tsx `DrivingBarMark`), after the address bar. */
  barMark?: ReactNode;
}

/**
 * The mark of an agent at work in the user's Chrome (chrome-surface.tsx): a quiet icon, named by its tooltip. Shown while a command runs, and between commands while the agent's
 * turn holds the tab. The built-in browser says the same on its operation bar (driving-bar.tsx).
 */
export function AgentBusyMark({
  activity,
  leased = false,
}: {
  activity: BrowserActivity | null;
  leased?: boolean;
}) {
  if (activity === null && !leased) return null;
  // A server newer than this Web App may name an action the dictionary does not know yet;
  // the raw name still says more than nothing.
  const actions = S.builtinBrowser.actions as Record<string, string | undefined>;
  const busyLabel =
    activity === null
      ? S.builtinBrowser.agentBusyTab
      : S.builtinBrowser.agentBusy(actions[activity.action] ?? activity.action);
  return (
    <ToolMark label={busyLabel} testId="builtin-browser-agent-busy">
      <BotIcon aria-hidden className="size-4 text-muted-foreground" />
    </ToolMark>
  );
}

/** The toolbar's frame: the kit's sub-bar under the tab strip, ruled off from the page. */
export function ToolbarRow({ children }: { children: ReactNode }) {
  return (
    <DockSubBar size="sm" className="bg-background">
      {children}
    </DockSubBar>
  );
}

/** The overflow menu's trigger, named by its tooltip like the other tools. */
export function MoreMenuTrigger() {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <DropdownMenuTrigger
            render={<Button variant="ghost" size="icon-sm" aria-label={S.builtinBrowser.more} />}
          />
        }
      >
        <EllipsisIcon />
      </TooltipTrigger>
      <TooltipContent>{S.builtinBrowser.more}</TooltipContent>
    </Tooltip>
  );
}

export function BrowserToolbar(props: BrowserToolbarProps) {
  const { tab } = props;
  return (
    <ToolbarRow>
      <ToolButton
        label={S.builtinBrowser.back}
        disabled={tab?.canGoBack !== true}
        onClick={props.onBack}
      >
        <ArrowLeftIcon />
      </ToolButton>
      <ToolButton
        label={S.builtinBrowser.forward}
        disabled={tab?.canGoForward !== true}
        onClick={props.onForward}
      >
        <ArrowRightIcon />
      </ToolButton>
      {tab?.loading === true ? (
        <ToolButton label={S.builtinBrowser.stop} onClick={props.onStop}>
          <XIcon />
        </ToolButton>
      ) : (
        <ToolButton
          label={S.builtinBrowser.reload}
          disabled={tab === null}
          onClick={props.onReload}
        >
          <RotateCwIcon />
        </ToolButton>
      )}
      {props.onHome !== null && (
        <ToolButton label={S.builtinBrowser.home} onClick={props.onHome}>
          <HouseIcon />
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
      {props.barMark}
      {props.loadWarning !== null && (
        <ToolMark label={props.loadWarning} testId="builtin-browser-load-warning">
          <StatusIcon status="warning" className="size-4" />
        </ToolMark>
      )}
      {props.pageSize}
      <DropdownMenu>
        <MoreMenuTrigger />
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={props.onImport}>
              <DownloadIcon />
              {S.builtinBrowser.importAction}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={props.onClearData}>
              <Trash2Icon />
              {S.builtinBrowser.clearDataAction}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={props.onSetHomepage}>
              <HouseIcon />
              {S.builtinBrowser.setHomepageAction}
            </DropdownMenuItem>
          </DropdownMenuGroup>
          {(props.onOpenExternal !== null || props.hostsPage) && <DropdownMenuSeparator />}
          {props.onOpenExternal !== null && (
            <DropdownMenuItem onClick={props.onOpenExternal}>
              <ExternalLinkIcon />
              {S.builtinBrowser.openExternal}
            </DropdownMenuItem>
          )}
          {props.hostsPage && (
            <DropdownMenuItem onClick={props.onDevTools}>
              <CodeIcon />
              {S.builtinBrowser.devTools}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </ToolbarRow>
  );
}
