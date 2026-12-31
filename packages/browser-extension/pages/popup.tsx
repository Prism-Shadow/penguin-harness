/**
 * The toolbar popup. First this tab: whether an agent may use it, with the one thing to do about
 * it (hand it over, take it back, take control while an agent holds it, let the agent go on). Then
 * the paired servers and how their connections stand, and the switch that pauses every agent.
 */
import {
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
  Separator,
  Switch,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { SettingsIcon } from "lucide-react";
import { isRestrictedUrl } from "../src/policy.js";
import {
  readControl,
  readPaused,
  readServers,
  readStatus,
  readTabSet,
  setPaused,
} from "../src/storage.js";
import { drivenCount, lookup } from "../src/tab-set.js";
import { needsReconnect, openPage, reconnect, ServerRow, useStored, useStrings } from "./page.js";

async function readPopup() {
  const [servers, status, tabSet, paused, control, [tab]] = await Promise.all([
    readServers(),
    readStatus(),
    readTabSet(),
    readPaused(),
    readControl(),
    chrome.tabs.query({ active: true, currentWindow: true }),
  ]);
  return { servers, status, tabSet, paused, control, tab };
}

type PopupState = Awaited<ReturnType<typeof readPopup>>;

/** What this tab is to the agents, and what the person can do about it. */
function ThisTab({ state, again }: { state: PopupState; again: () => void }) {
  const strings = useStrings();
  const { servers, status, tabSet, control, tab } = state;
  const tabId = tab?.id;
  if (tabId === undefined) return null;
  const send = (message: object) => () =>
    void chrome.runtime.sendMessage({ tabId, ...message }).then(again);

  const driven = lookup(tabSet, tabId);
  let note = strings.popupNotHandedOver;
  let actions;
  if (driven !== undefined && driven.released === undefined) {
    const label = servers.find((s) => s.origin === driven.server)?.label ?? driven.server;
    const lease = control[String(tabId)];
    // An agent's turn holds the person's input back: they take control, or hand it back.
    const held = lease !== undefined && !lease.allowWhileDriving ? lease.control : null;
    note =
      held === "agent"
        ? strings.popupAgentDriving
        : held === null
          ? strings.popupDriven(label)
          : strings.popupUserControl;
    actions = (
      <>
        {held !== null && (
          <Button
            className="w-full"
            onClick={send({ type: "control", to: held === "agent" ? "user" : "agent" })}
          >
            {held === "agent" ? strings.popupTakeControl : strings.popupHandBack}
          </Button>
        )}
        <Button className="w-full" variant="outline" onClick={send({ type: "give-back" })}>
          {strings.popupRelease}
        </Button>
      </>
    );
  } else if (isRestrictedUrl(tab?.url || tab?.pendingUrl)) {
    note = strings.popupRestricted;
  } else {
    if (driven?.released !== undefined) note = strings.popupReleased;
    // The main button is a server that can take the tab now.
    const ready = servers.find((server) => status[server.origin]?.status === "connected");
    actions = servers.map((server) => (
      <Button
        key={server.origin}
        className="w-full"
        variant={server === ready ? "default" : "outline"}
        onClick={send({ type: "adopt", origin: server.origin })}
      >
        {servers.length === 1 ? strings.popupAdd : strings.popupAddTo(server.label)}
      </Button>
    ));
  }
  return (
    <section id="tab" className="flex flex-col gap-3 p-4">
      <p className="text-sm">{note}</p>
      {actions && <div className="flex flex-col gap-2">{actions}</div>}
    </section>
  );
}

/** The switch that pauses every agent, and how many tabs they have. */
function Pause({ state }: { state: PopupState }) {
  const strings = useStrings();
  const tabs = strings.popupTabs(drivenCount(state.tabSet));
  return (
    <>
      <Separator />
      <div className="px-1.5 py-2">
        <Item size="sm">
          <ItemContent>
            <ItemTitle id="pause-label">{strings.popupPause}</ItemTitle>
            <ItemDescription id="count">
              {state.paused ? strings.popupPaused(tabs) : tabs}
            </ItemDescription>
          </ItemContent>
          <ItemActions>
            <Switch
              id="pause"
              aria-labelledby="pause-label"
              checked={state.paused}
              onCheckedChange={(on) => void setPaused(on)}
            />
          </ItemActions>
        </Item>
      </div>
    </>
  );
}

function Popup() {
  const strings = useStrings();
  const [state, again] = useStored(readPopup);
  if (state === null) return null;
  const { servers, status } = state;
  const settings = () => void chrome.runtime.openOptionsPage();
  if (servers.length === 0)
    return (
      <main className="w-80">
        <Empty>
          <EmptyHeader>
            <img src="../icons/penguin-logo.svg" alt="" className="size-10" />
            <EmptyTitle>{strings.popupNotPaired}</EmptyTitle>
            <EmptyDescription>{strings.popupNotPairedWhy}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button id="settings" onClick={settings}>
              {strings.popupPair}
            </Button>
          </EmptyContent>
        </Empty>
        {/* A pause outlives the last server, and only this switch ends it. */}
        {state.paused && <Pause state={state} />}
      </main>
    );
  return (
    <main className="w-80">
      <header className="flex items-center gap-2 px-4 pt-3">
        <img src="../icons/penguin-logo.svg" alt="" className="size-5" />
        <h1 className="flex-1 text-sm font-medium">{strings.appName}</h1>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                id="settings"
                variant="ghost"
                size="icon-sm"
                aria-label={strings.popupSettings}
                onClick={settings}
              />
            }
          >
            <SettingsIcon />
          </TooltipTrigger>
          <TooltipContent>{strings.popupSettings}</TooltipContent>
        </Tooltip>
      </header>
      <ThisTab state={state} again={again} />
      <Separator />
      <ItemGroup id="servers" className="px-1.5 py-2">
        {servers.map((server) => (
          <ServerRow
            key={server.origin}
            server={server}
            state={status[server.origin]}
            actions={
              needsReconnect(status[server.origin]) && (
                <Button variant="outline" size="sm" onClick={() => reconnect(server.origin)}>
                  {strings.reconnect}
                </Button>
              )
            }
          />
        ))}
      </ItemGroup>
      <Pause state={state} />
    </main>
  );
}

openPage(<Popup />);
