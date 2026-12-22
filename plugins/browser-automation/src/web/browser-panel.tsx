/**
 * The built-in browser's dock panel: its tab strip, its toolbar, and the viewport slot the
 * browser layer (browser-layer.tsx) lays the page on screen over. The panel lists only the current
 * conversation's pages, while the layer keeps other conversations' pages alive off screen — the panel holds no page itself, it only registers where the page should appear.
 *
 * An empty panel opens one new tab by itself when it comes on screen (use-auto-first-tab.ts), as
 * the terminal does; closing the last tab leaves the New tab button. A new tab
 * opens the homepage when one is set, and reads as that homepage while it loads. A blank one
 * shows the start page (new-tab-page.tsx), a few common sites, rather than a white page, and the
 * address bar takes the focus to wait for an address. A tab whose page crashed shows that in the slot, with
 * Reload, instead of the dead page's blank area. Where the built-in browser cannot run (outside
 * the desktop app, an older shell) the panel says so instead, and offers to switch to the user's
 * own Chrome only when there is one: a Chrome paired to the account, connected or not right now.
 * With none paired it says where to pair one; with the admin's switch off it offers nothing.
 *
 * While the agents drive the user's own Chrome the panel is the Chrome surface instead
 * (chrome-surface.tsx): the built-in pages stay alive out of sight, since nothing registers a
 * slot for them. Which of the two the agents drive is chosen in Settings › Browser; the panel's
 * menu does not offer it.
 *
 * A Session on a machine has its pages here as well: a machine runs a plain server with no
 * browser of its own, so this server holds them for it and relays them to its agents
 * (machine-relay.ts). The panel is this window's own browser for it, as for a local Session.
 */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { MonitorXIcon } from "lucide-react";
import {
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Spinner,
} from "@prismshadow/penguin-kit";
import { useWindowShown } from "@prismshadow/penguin-ui";
import type { SessionWorkbenchScope } from "@prismshadow/penguin-web-plugin";
import { showWorkbenchGroup } from "./dock-scope";
import { ManagedBrowserPages } from "./managed-browser-pages";
import { S } from "./strings";
import { isBlankUrl, isWebUrl } from "./address";
import {
  activateBrowserTab,
  closeBrowserTab,
  openBrowserTab,
  switchBrowserBackend,
} from "./browser-actions";
import {
  activeTab,
  canOfferFirstTab,
  sessionTabs,
  addressOf,
  builtinUsable,
  chromeInfo,
  guestForTab,
  startPageShown,
  tabBusy,
  type BrowserState,
} from "./browser-state";
import { browserState, subscribeBrowser } from "./browser-store";
import { BrowserTabStrip } from "./browser-tab-strip";
import { BrowserToolbar } from "./browser-toolbar";
import { chromeStanding } from "./chrome-status-row";
import { ChromeSurface } from "./chrome-surface";
import { ClearDataDialog } from "./clear-data-dialog";
import { DrivingBarMark } from "./driving-bar";
import { HomepageDialog } from "./homepage-dialog";
import { ImportDialog } from "./import-dialog";
import { heavyTabMemory, loadWarningText } from "./load";
import { NewTabPage } from "./new-tab-page";
import { PageSizeMenu } from "./page-size-menu";
import { PairingDialog } from "./pairing-dialog";
import { useAutoFirstTab } from "./use-auto-first-tab";
import { useBoxSize } from "./use-box-size";
import { registerSlot, setSlotVisible } from "./slot-registry";
import { webviewForTab, type WebviewElement } from "./webview-registry";

/**
 * Runs a command on the page element of a tab. The element refuses every call until its
 * page has attached, and a page that is not there cannot be driven anyway, so a refusal is
 * dropped rather than surfaced.
 */
function drive(tabId: number | null, command: (view: WebviewElement) => void): void {
  const view = webviewForTab(tabId);
  if (view === null) return;
  try {
    command(view);
  } catch {
    // Not attached yet, or already gone.
  }
}

/**
 * Whether the focus is in a text field outside `panel`, such as the composer or a dialog's
 * field. A blank tab coming on screen does not take the focus from someone typing there.
 */
function typingElsewhere(panel: HTMLElement | null): boolean {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || panel?.contains(focused) === true) return false;
  const tag = focused.tagName;
  return focused.isContentEditable || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

/** Why the browser cannot run here, in the words the panel shows. */
function unavailableDetail(state: BrowserState): string | undefined {
  if (!state.supported) return S.builtinBrowser.unavailableDesktop;
  switch (state.reason) {
    case "not_desktop":
      return S.builtinBrowser.unavailableDesktop;
    case "shell_unsupported":
      return S.builtinBrowser.unavailableShell;
    case "no_window":
      return S.builtinBrowser.unavailableWindow;
    default:
      return undefined;
  }
}

export function BuiltinBrowserPanel({
  active,
  scope,
}: {
  active: boolean;
  scope?: SessionWorkbenchScope;
}) {
  const now = useSyncExternalStore(subscribeBrowser, browserState, browserState);
  // The store is the conversation's on screen. A panel drawn for one that is being left keeps that
  // one's tabs until it is gone, rather than taking on the next one's.
  const drawn = useRef<BrowserState | null>(null);
  if (active) drawn.current = now;
  const live =
    !active && drawn.current !== null && drawn.current.scope !== now.scope ? drawn.current : now;
  const windowShown = useWindowShown();
  const desktop = live.backends?.some((entry) => entry.backend === "builtin" && entry.available);
  const native = scope !== undefined && desktop && live.supported && live.backend === "builtin";
  const sessionId = scope?.sessionId,
    projectId = scope?.projectId;
  useLayoutEffect(() => {
    if (native && active && windowShown && sessionId && projectId)
      return showWorkbenchGroup(sessionId, projectId);
  }, [native, active, windowShown, sessionId, projectId]);
  // A group needs the server's desktop capability before reading native tabs; standalone servers
  // use the account's Chrome surface below. A window that hosts no pages lists a local group's.
  if (scope !== undefined && desktop === undefined)
    return (
      <Empty className="h-full">
        <EmptyHeader>
          <EmptyMedia>
            <Spinner aria-label={S.common.loading} />
          </EmptyMedia>
        </EmptyHeader>
      </Empty>
    );
  if (scope && scope.machineId === null && !native && desktop)
    return (
      <ManagedBrowserPages
        key={JSON.stringify([scope.machineId, scope.projectId, scope.sessionId])}
        scope={scope}
        active={active}
      />
    );
  const state = scope ? { ...live, scope: scope.sessionId, projectId: scope.projectId } : live;
  const chrome = chromeInfo(state);
  if (state.backend === "chrome" && chrome !== null) {
    return <ChromeSurface state={state} active={active} />;
  }
  if (!builtinUsable(state)) {
    const standing = chrome === null ? null : chromeStanding(chrome);
    // There is a Chrome to switch to once one is paired, even while it is not connected (the
    // Chrome surface then says how to reconnect it). None paired: the pairing dialog opens here.
    const chromePaired = standing === "connected" || standing === "disconnected";
    const description = [
      unavailableDetail(state),
      standing === "unpaired" ? S.builtinBrowser.unavailablePairChrome : undefined,
    ]
      .filter((line) => line !== undefined)
      .join(" ");
    return (
      <Empty className="h-full overflow-y-auto">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <MonitorXIcon />
          </EmptyMedia>
          <EmptyTitle>{S.builtinBrowser.unavailableTitle}</EmptyTitle>
          {description !== "" && <EmptyDescription>{description}</EmptyDescription>}
        </EmptyHeader>
        {chromePaired && (
          <EmptyContent>
            <Button size="sm" onClick={() => void switchBrowserBackend("chrome")}>
              {S.builtinBrowser.useChrome}
            </Button>
          </EmptyContent>
        )}
        {standing === "unpaired" && <ConnectChrome />}
      </Empty>
    );
  }
  return <BrowserSurface state={state} active={active} {...(scope ? { group: scope } : {})} />;
}

/** The way to pair a Chrome, from the panel that has no browser of its own to show. */
function ConnectChrome() {
  const [pairing, setPairing] = useState(false);
  return (
    <EmptyContent>
      <Button size="sm" onClick={() => setPairing(true)}>
        {S.builtinBrowser.connectChrome}
      </Button>
      <PairingDialog open={pairing} onClose={() => setPairing(false)} />
    </EmptyContent>
  );
}

function BrowserSurface({
  state,
  active,
  group,
}: {
  state: BrowserState;
  active: boolean;
  group?: SessionWorkbenchScope;
}) {
  const tab = activeTab(state);
  const tabId = tab?.id ?? null;
  const [importOpen, setImportOpen] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [homepageOpen, setHomepageOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const addressRef = useRef<HTMLInputElement | null>(null);

  // The slot is where the layer puts the page on screen; it says so only while this panel is
  // the tab its dock shows and its window is on screen (a hidden dock, another tab in front, or a
  // workbench tab shown over the Chat window parks the page instead: the page is laid over the
  // slot from outside the window, so hiding the window does not hide it).
  const slotRef = useRef<HTMLDivElement | null>(null);
  const slotSize = useBoxSize(slotRef);
  const [slotId] = useState(() => Symbol("builtin-browser-slot"));
  const windowShown = useWindowShown();
  useLayoutEffect(() => {
    const element = slotRef.current;
    return element === null ? undefined : registerSlot(slotId, element);
  }, [slotId]);
  useLayoutEffect(
    () => setSlotVisible(slotId, active && windowShown),
    [slotId, active, windowShown],
  );

  // A blank tab coming on screen waits for an address, so the address bar takes the focus,
  // unless the user is typing somewhere else. It is decided once this window hosts the tab's
  // page: until then a tab opening the homepage cannot be told from a blank one. The field is
  // keyed by tab, so the one focused is the new tab's.
  const address = tab === null ? "" : addressOf(state, tab);
  const blankOnScreen =
    active && tab !== null && guestForTab(state, tab.id) !== null && isBlankUrl(address)
      ? tab.id
      : null;
  useEffect(() => {
    if (blankOnScreen !== null && !typingElsewhere(rootRef.current)) addressRef.current?.focus();
  }, [blankOnScreen]);
  const firstTabAvailable = canOfferFirstTab(state, {
    conversation: state.scope,
    browserShown: active && windowShown,
  });
  const newTab = () => void openBrowserTab(undefined, state, group);
  useAutoFirstTab(firstTabAvailable, active && windowShown, state.scope, newTab);

  const navigate = (url: string) => {
    if (tabId === null) {
      void openBrowserTab(url, state, group);
      return;
    }
    drive(tabId, (view) => {
      // A navigation the next one interrupts rejects; the page shows where it ended up.
      view.loadURL(url).catch(() => undefined);
      view.focus();
    });
  };

  const openExternal =
    tab !== null && isWebUrl(tab.url)
      ? () => window.open(tab.url, "_blank", "noopener,noreferrer")
      : null;
  const { homepage } = state;
  const goHome = homepage !== null ? () => navigate(homepage) : null;
  const reload = () => drive(tabId, (view) => view.reload());

  return (
    <div ref={rootRef} className="flex h-full min-h-0 flex-col">
      {sessionTabs(state).length > 0 && (
        <BrowserTabStrip
          tabs={sessionTabs(state)}
          activeTabId={tab?.id ?? null}
          address={(shown) => addressOf(state, shown)}
          busy={(id) => tabBusy(state, id)}
          heavyMemory={(id) => heavyTabMemory(state.metrics, id)}
          onSelect={(id) => activateBrowserTab(id, "builtin", group)}
          onClose={(id) => closeBrowserTab(id, group)}
          onNew={newTab}
        />
      )}
      <BrowserToolbar
        tab={tab}
        address={address}
        addressPending={tab === null && !firstTabAvailable}
        loadWarning={loadWarningText(state.metrics, state.tabs.length)}
        hostsPage={guestForTab(state, tabId) !== null}
        addressRef={addressRef}
        onBack={() => drive(tabId, (view) => view.goBack())}
        onForward={() => drive(tabId, (view) => view.goForward())}
        onReload={reload}
        onStop={() => drive(tabId, (view) => view.stop())}
        onHome={goHome}
        onNavigate={navigate}
        onImport={() => setImportOpen(true)}
        onClearData={() => setClearOpen(true)}
        onSetHomepage={() => setHomepageOpen(true)}
        onOpenExternal={openExternal}
        onDevTools={() => drive(tabId, (view) => view.openDevTools())}
        pageSize={<PageSizeMenu tab={tab} slot={slotSize} />}
        barMark={tab !== null ? <DrivingBarMark state={state} tabId={tab.id} /> : null}
      />
      {/* A page with a fixed size is drawn scaled down inside the slot: the muted ground around
          it shows where the page ends, whatever the page's own background. */}
      <div
        ref={slotRef}
        data-testid="builtin-browser-viewport"
        data-dock-slot="builtin-browser"
        className={`relative min-h-0 flex-1 overflow-hidden ${tab?.viewport !== undefined ? "bg-muted" : ""}`}
      >
        {firstTabAvailable && (
          <div className="flex h-full items-center justify-center">
            <Button size="sm" onClick={newTab}>
              {S.builtinBrowser.newTab}
            </Button>
          </div>
        )}
        {startPageShown(state, tab) && <NewTabPage onOpen={navigate} />}
        {tab?.crashed !== undefined && (
          <Empty data-testid="builtin-browser-crashed" className="h-full overflow-y-auto">
            <EmptyHeader>
              <EmptyTitle>{S.builtinBrowser.crashedTitle}</EmptyTitle>
              <EmptyDescription>
                {tab.crashed === "oom"
                  ? S.builtinBrowser.crashedOutOfMemory
                  : S.builtinBrowser.crashedBody}
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button size="sm" onClick={reload}>
                {S.builtinBrowser.reload}
              </Button>
            </EmptyContent>
          </Empty>
        )}
      </div>

      <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} />
      <ClearDataDialog open={clearOpen} onClose={() => setClearOpen(false)} />
      {homepageOpen && (
        <HomepageDialog
          homepage={homepage}
          currentPage={tab !== null && isWebUrl(tab.url) ? tab.url : null}
          onClose={() => setHomepageOpen(false)}
        />
      )}
    </div>
  );
}
