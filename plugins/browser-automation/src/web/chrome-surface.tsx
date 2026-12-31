/**
 * The Browser panel while the agents drive the user's own Chrome: the same in the desktop app and
 * in a plain browser, since no page of it lives in this window.
 *
 * - Connected: the tab strip lists the tabs the extension drives (× closes one in Chrome, + opens
 *   a new one there, a tab picked here comes to the front there too), the toolbar holds the
 *   address bar (Enter loads the address in that tab), the page size control (a fixed size moves
 *   the tab into a Chrome window of its own, sized to it) and the menu, and in place of the page a
 *   quiet card says the tab is open in Chrome, with "Show in Chrome". While an agent's turn holds
 *   the tab the card wears the pulsing ring and the toolbar the agent's mark, as on the built-in
 *   browser; with the user's input blocked meanwhile the card also offers "Take control", and
 *   once the user holds the tab it says so and offers "Hand back to Agent".
 *   With no tab yet, the card says where the agents' pages will appear.
 * - No Chrome paired: the pairing steps in place of the page, while the panel is on screen (a
 *   hidden panel asks for no code).
 * - Paired but not connected: which Chrome, and a fold with what to check, and pairing again.
 * - The admin switched Chrome connections off: that, and nothing to do about it here.
 *
 * The menu stays in every state and holds one row, how the user's Chrome stands, with pairing
 * or Settings › Browser behind it (chrome-status-row.tsx). Connected, it ends the toolbar; in
 * every other state there is no toolbar to draw (a bar holding one button is an empty bar), so
 * it stands beside the pairing heading, or in the pane's corner over a state that has none.
 * Switching back to the built-in browser is done in Settings › Browser.
 */
import { useRef, useState, type ReactNode } from "react";
import { MonitorSmartphoneIcon, PlugIcon, UnplugIcon } from "lucide-react";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Fold,
  FoldContent,
  FoldTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { S } from "./strings";
import { requestSettings } from "@prismshadow/penguin-web-plugin";
import { AddressBar } from "./address-bar";
import {
  activateBrowserTab,
  closeChromeTab,
  navigateChromeTab,
  openBrowserTab,
  switchTabControl,
} from "./browser-actions";
import { BrowserTabStrip } from "./browser-tab-strip";
import { AgentBusyMark, MoreMenuTrigger, ToolbarRow } from "./browser-toolbar";
import { ChromeStatusRow, chromeStanding } from "./chrome-status-row";
import {
  agentHoldsAlone,
  chromeInfo,
  currentActivity,
  leaseOfTab,
  shownActiveTab,
  tabBusy,
  userHolds,
  type BrowserState,
} from "./browser-state";
import { PageSizeMenu } from "./page-size-menu";
import { PairingDialog, PairingSteps } from "./pairing-dialog";

export function ChromeSurface({ state, active }: { state: BrowserState; active: boolean }) {
  const [pairing, setPairing] = useState(false);
  const addressRef = useRef<HTMLInputElement | null>(null);
  const info = chromeInfo(state);
  const standing = info === null ? "unpaired" : chromeStanding(info);
  const connected = state.available && standing === "connected";
  const { chrome } = state;
  const tab = shownActiveTab(state);
  const connect = () => setPairing(true);
  const navigate = (url: string) => {
    if (tab === null) void openBrowserTab(url);
    else navigateChromeTab(tab.id, url);
  };
  const lease = tab === null ? null : leaseOfTab(state, tab.id);
  const ringShown =
    connected &&
    tab !== null &&
    (state.activity[tab.id] !== undefined || lease?.control === "agent");
  const takeable = connected && tab !== null && agentHoldsAlone(state, tab.id);
  const held = connected && tab !== null && userHolds(state, tab.id);

  const menu = (
    <DropdownMenu>
      <MoreMenuTrigger />
      <DropdownMenuContent align="end" className="w-72">
        {info !== null && (
          <ChromeStatusRow
            info={info}
            onConnect={connect}
            onManage={() => requestSettings({ section: "browser" })}
          />
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  let body: ReactNode;
  if (connected) {
    body =
      tab === null ? (
        <Empty className="h-full">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <MonitorSmartphoneIcon />
            </EmptyMedia>
            <EmptyTitle>{S.builtinBrowser.chromeNoTabsTitle}</EmptyTitle>
            <EmptyDescription>{S.builtinBrowser.chromeNoTabsBody}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <Empty className="h-full">
          <EmptyHeader>
            <EmptyTitle>{S.builtinBrowser.chromeTabCard}</EmptyTitle>
            <EmptyDescription className="wrap-anywhere">
              {held ? S.builtinBrowser.userHoldsTab : tab.url}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent className="flex-row justify-center">
            <Button
              size="sm"
              variant={held || takeable ? "outline" : "default"}
              onClick={() => activateBrowserTab(tab.id, "chrome")}
            >
              {S.builtinBrowser.showInChrome}
            </Button>
            {held && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      size="sm"
                      data-testid="builtin-browser-hand-back"
                      onClick={() => void switchTabControl(tab.id, "agent")}
                    />
                  }
                >
                  {S.builtinBrowser.handBack}
                </TooltipTrigger>
                <TooltipContent>{S.builtinBrowser.handBackHint}</TooltipContent>
              </Tooltip>
            )}
            {takeable && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      size="sm"
                      data-testid="browser-chrome-take-control"
                      onClick={() => void switchTabControl(tab.id, "user")}
                    />
                  }
                >
                  {S.builtinBrowser.takeControl}
                </TooltipTrigger>
                <TooltipContent>{S.builtinBrowser.takeControlHint}</TooltipContent>
              </Tooltip>
            )}
          </EmptyContent>
        </Empty>
      );
  } else if (standing === "disabled") {
    body = (
      <Empty className="h-full">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <UnplugIcon />
          </EmptyMedia>
          <EmptyTitle>{S.builtinBrowser.chromeDisabledTitle}</EmptyTitle>
          <EmptyDescription>{S.builtinBrowser.chromeDisabledBody}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  } else if (standing === "unpaired") {
    body = (
      <div
        data-testid="browser-chrome-unpaired"
        className="mx-auto flex max-w-md flex-col gap-4 px-4 py-6"
      >
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2">
            <h3 className="min-w-0 text-sm font-medium">{S.builtinBrowser.pairTitle}</h3>
            {menu}
          </div>
          <p className="text-sm text-muted-foreground">{S.builtinBrowser.chromeUnpairedIntro}</p>
        </div>
        {active && <PairingSteps origin={window.location.origin} />}
      </div>
    );
  } else {
    body = (
      <Empty data-testid="browser-chrome-disconnected" className="h-full">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <PlugIcon />
          </EmptyMedia>
          <EmptyTitle>{S.builtinBrowser.chromeDisconnectedTitle}</EmptyTitle>
          <EmptyDescription>
            {S.builtinBrowser.chromeDisconnectedBody(info?.extension?.name ?? null)}
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Fold className="w-full max-w-sm text-start">
            <FoldTrigger size="sm">{S.builtinBrowser.reconnectHelp}</FoldTrigger>
            <FoldContent>
              <ul className="flex list-disc flex-col gap-1 ps-4 text-sm text-muted-foreground">
                <li>{S.builtinBrowser.reconnectOpen}</li>
                <li>{S.builtinBrowser.reconnectResume}</li>
                <li>
                  {S.builtinBrowser.reconnectPair}{" "}
                  <Button variant="link" size="sm" onClick={connect}>
                    {S.builtinBrowser.connectChrome}
                  </Button>
                </li>
              </ul>
            </FoldContent>
          </Fold>
        </EmptyContent>
      </Empty>
    );
  }

  return (
    <div
      data-testid="browser-chrome-surface"
      data-standing={standing}
      className="flex h-full min-h-0 flex-col"
    >
      {connected && (
        <BrowserTabStrip
          tabs={chrome.tabs}
          activeTabId={chrome.activeTabId}
          address={(shown) => shown.url}
          busy={(id) => tabBusy(state, id)}
          heavyMemory={() => null}
          onSelect={(id) => activateBrowserTab(id, "chrome")}
          onClose={closeChromeTab}
          onNew={() => void openBrowserTab()}
        />
      )}
      {connected && (
        <ToolbarRow>
          {/* Keyed by tab: switching tabs drops a half-typed address instead of carrying it over. */}
          <AddressBar
            key={tab?.id ?? "none"}
            url={tab?.url ?? ""}
            onNavigate={navigate}
            inputRef={addressRef}
            suggest={false}
          />
          <AgentBusyMark
            activity={!held ? currentActivity(state) : null}
            leased={lease?.control === "agent"}
          />
          {/* The page is not drawn here: its size is its own Chrome window's, shown whole. */}
          <PageSizeMenu tab={tab} slot={null} />
          {menu}
        </ToolbarRow>
      )}
      <div className="relative min-h-0 flex-1 overflow-y-auto">
        {!connected && standing !== "unpaired" && (
          <div className="absolute end-2 top-2">{menu}</div>
        )}
        {body}
        {ringShown && (
          <div
            aria-hidden
            data-testid="browser-chrome-agent-ring"
            className="browser-agent-ring pointer-events-none absolute inset-0 text-info"
          />
        )}
      </div>
      <PairingDialog open={pairing} onClose={() => setPairing(false)} />
    </div>
  );
}
