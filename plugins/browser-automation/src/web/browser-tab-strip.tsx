/**
 * The browser's own tab strip, under the dock's header: one tab per page (favicon, title, ×) and a
 * "+" for a new tab. The panel passes only the current conversation's entries from the server
 * registry. Kit parts: the Dock's `DockHeader` / `DockTabList` / `DockTab` / `DockActions`, as the
 * terminal panel's shells use them; the strip is the `Tabs` the panel's root provides.
 *
 * A page still loading shows a spinner where its icon goes, and a tab's first page is named after
 * the address it is opening until the page has a title; a crashed page shows the warning mark; a
 * page an agent is working in carries the running dot, and one of the heaviest while the browser
 * warns about memory a small warning mark — each named in the tab's tooltip.
 */
import { useState } from "react";
import { GlobeIcon, PlusIcon } from "lucide-react";
import type { BuiltinBrowserTab } from "@prismshadow/penguin-server/api";
import {
  DockActions,
  DockHeader,
  DockTab,
  DockTabList,
  Spinner,
  StatusIcon,
  Tabs,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { S } from "./strings";
import { faviconSrc, isBlankUrl, tabLabel } from "./address";
import { formatMemory } from "./load";
import { ToolButton } from "./browser-toolbar";

function TabIcon({ tab }: { tab: BuiltinBrowserTab }) {
  // A favicon that fails to load falls back to the globe, and stays there for that address. The
  // favicon is the site's own picture and keeps its colours; the globe is the strip's chrome.
  const [failed, setFailed] = useState<string | null>(null);
  if (tab.crashed !== undefined) {
    return <StatusIcon status="error" aria-label={S.builtinBrowser.crashedTab} />;
  }
  if (tab.loading) return <Spinner aria-label={S.common.loading} />;
  const src = faviconSrc(tab.favicon, window.location.origin);
  if (src === null || src === failed) return <GlobeIcon aria-hidden />;
  return (
    <img
      src={src}
      alt=""
      width={16}
      height={16}
      referrerPolicy="no-referrer"
      onError={() => setFailed(src)}
      className="size-4 shrink-0 rounded-sm"
    />
  );
}

export function BrowserTabStrip({
  tabs,
  activeTabId,
  address,
  busy,
  heavyMemory,
  onSelect,
  onClose,
  onNew,
}: {
  tabs: BuiltinBrowserTab[];
  activeTabId: number | null;
  /** A tab's address as the panel shows it: its page's, or the one it is opening. */
  address: (tab: BuiltinBrowserTab) => string;
  /** Whether an agent is working in a tab right now. */
  busy: (tabId: number) => boolean;
  /** The memory (KB) of a tab the load warning points at, else null. */
  heavyMemory: (tabId: number) => number | null;
  onSelect: (tabId: number) => void;
  onClose: (tabId: number) => void;
  onNew: () => void;
}) {
  return (
    <Tabs
      value={activeTabId === null ? null : String(activeTabId)}
      onValueChange={(key: string) => onSelect(Number(key))}
      className="shrink-0 gap-0"
    >
      <DockHeader>
        <DockTabList aria-label={S.builtinBrowser.tabs}>
          {tabs.map((tab) => {
            const shown = address(tab);
            const label = tabLabel({ title: tab.title, url: shown }, S.builtinBrowser.untitled);
            const working = busy(tab.id);
            const heavyKB = heavyMemory(tab.id);
            const heavy =
              heavyKB === null ? null : S.builtinBrowser.load.heavyTab(formatMemory(heavyKB));
            // The tooltip carries what a cut-off tab cannot: the whole title, the address, the
            // agent at work in it, a crash, and the memory it holds when the browser warns.
            const lines = [label];
            if (!isBlankUrl(shown) && shown !== label) lines.push(shown);
            if (tab.crashed !== undefined) lines.push(S.builtinBrowser.crashedTab);
            if (working) lines.push(S.builtinBrowser.agentBusyTab);
            if (heavy !== null) lines.push(heavy);
            return (
              <Tooltip key={tab.id}>
                <TooltipTrigger
                  render={
                    <DockTab
                      value={String(tab.id)}
                      data-testid="builtin-browser-tab"
                      data-tab-id={tab.id}
                      onClose={() => onClose(tab.id)}
                      closeLabel={S.builtinBrowser.closeTab}
                    />
                  }
                >
                  <TabIcon tab={tab} />
                  <span className="max-w-48 min-w-0 truncate">{label}</span>
                  {/* Named in the tab's tooltip, so the marks themselves are decoration. */}
                  {working && <StatusIcon status="running" className="size-3.5" />}
                  {heavy !== null && (
                    <StatusIcon
                      status="warning"
                      aria-label={heavy}
                      data-testid="builtin-browser-heavy-tab"
                    />
                  )}
                </TooltipTrigger>
                <TooltipContent className="whitespace-pre-line">{lines.join("\n")}</TooltipContent>
              </Tooltip>
            );
          })}
        </DockTabList>
        <DockActions>
          <ToolButton
            label={S.builtinBrowser.newTab}
            onClick={onNew}
            data-testid="builtin-browser-new-tab"
          >
            <PlusIcon />
          </ToolButton>
        </DockActions>
      </DockHeader>
    </Tabs>
  );
}
