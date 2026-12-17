/**
 * The operation bar over a page an agent's turn holds, there the whole time the turn holds the tab
 * and gone when it lets go. It floats: a one-line card at the top centre of the page area, a small
 * gap below the toolbar, in the layer the app draws over the page (agent-overlay.tsx), so the
 * page never moves for it. It is under the agent's cursor there and over the shield, so its
 * buttons take presses on a locked page and the cursor's label is never hidden by it. Its width is
 * the page area's less the gaps, up to a fixed cap, whatever it says: switching actions or states
 * never moves its buttons, and a sentence longer than the room ends in an ellipsis.
 *
 * - The agent holds the tab: what it is doing ("Agent is clicking"), or that it uses this tab
 *   between its commands, with "Take control" while the user's input is blocked. With "Let me use
 *   the browser while the Agent drives" on, nothing is blocked and there is no control to take, so
 *   the bar only says what the agent is doing.
 * - The user took control: that Agent is waiting, with "Hand back to Agent".
 *
 * Its × hides it for this lease and this holder (driving-bar-closed.ts): the page stays as locked
 * as it was, and the toolbar shows the mark below in its place, which brings it back. A press the
 * shield kept from the page (shield-presses.ts) brings it in again too, pointing at its button, as
 * do control changing hands and the next lease.
 *
 * Kit parts: an outline `Item` lifted on the popover surface, its icon in the bar's tone (the
 * agent's bot, or the hand of a user in control), a small outline `Button` for the action and a
 * ghost icon `Button` named by its `Tooltip` for the ×, like the toolbar's tools.
 */
import { useSyncExternalStore } from "react";
import { BotIcon, HandIcon, XIcon } from "lucide-react";
import {
  Button,
  Item,
  ItemActions,
  ItemContent,
  ItemMedia,
  ItemTitle,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { toneInk } from "@prismshadow/penguin-web-plugin";
import type { BrowserState } from "./browser-state";
import { agentHoldsAlone, leaseOfTab } from "./browser-state";
import { switchTabControl } from "./browser-actions";
import { ToolButton } from "./browser-toolbar";
import {
  closeDrivingBar,
  drivingBarClosed,
  drivingBarClosedVersion,
  showDrivingBar,
  subscribeDrivingBarClosed,
} from "./driving-bar-closed";
import { shieldPresses, subscribeShieldPresses } from "./shield-presses";
import { S } from "./strings";

/** What the bar says about the tab, or null when no agent's turn holds it. */
export function drivingBarText(state: BrowserState, tabId: number): string | null {
  const lease = leaseOfTab(state, tabId);
  if (lease === null) return null;
  if (lease.control === "user") return S.builtinBrowser.userHoldsTab;
  const activity = state.activity[tabId];
  if (activity === undefined) return S.builtinBrowser.agentBusyTab;
  // A server newer than this Web App may name an action the dictionary does not know yet; the raw
  // name still says more than nothing.
  const actions = S.builtinBrowser.actions as Record<string, string | undefined>;
  return S.builtinBrowser.agentBusy(actions[activity.action] ?? activity.action);
}

function useDrivingBarClosed(state: BrowserState, tabId: number): boolean {
  useSyncExternalStore(subscribeDrivingBarClosed, drivingBarClosedVersion, drivingBarClosedVersion);
  return drivingBarClosed(state, tabId);
}

export function DrivingBar({ state, tabId }: { state: BrowserState; tabId: number }) {
  const presses = useSyncExternalStore(
    subscribeShieldPresses,
    () => shieldPresses(tabId),
    () => 0,
  );
  const closed = useDrivingBarClosed(state, tabId);
  const text = drivingBarText(state, tabId);
  if (text === null || closed) return null;
  const userHolds = leaseOfTab(state, tabId)?.control === "user";
  const action = userHolds
    ? { label: S.builtinBrowser.handBack, onClick: () => void switchTabControl(tabId, "agent") }
    : agentHoldsAlone(state, tabId)
      ? { label: S.builtinBrowser.takeControl, onClick: () => void switchTabControl(tabId, "user") }
      : undefined;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-2 flex justify-center px-1.5">
      {/* Keyed by the presses: each one brings the bar in again. */}
      <div
        key={presses}
        data-testid="builtin-browser-driving-bar"
        data-control={userHolds ? "user" : "agent"}
        className="browser-driving-bar-in pointer-events-auto w-full max-w-md"
      >
        <Item
          variant="outline"
          size="sm"
          role="status"
          // One line whatever it says: the words truncate, the buttons never wrap or shrink.
          className="flex-nowrap bg-popover text-popover-foreground shadow-lg"
        >
          <ItemMedia variant="icon" className={userHolds ? toneInk.attention : toneInk.busy}>
            {userHolds ? <HandIcon /> : <BotIcon />}
          </ItemMedia>
          <ItemContent>
            <ItemTitle className="w-full">{text}</ItemTitle>
          </ItemContent>
          <ItemActions className="shrink-0">
            {action !== undefined && (
              <Button variant="outline" size="xs" onClick={action.onClick}>
                {action.label}
              </Button>
            )}
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={S.builtinBrowser.hideBar}
                    onClick={() => closeDrivingBar(tabId)}
                  />
                }
              >
                <XIcon />
              </TooltipTrigger>
              <TooltipContent>{S.builtinBrowser.hideBar}</TooltipContent>
            </Tooltip>
          </ItemActions>
        </Item>
      </div>
    </div>
  );
}

/**
 * The toolbar's stand-in for a closed bar: a flat icon in the bar's tone, named by what the bar
 * says, that brings the bar back. Nothing while the bar is up or no turn holds the tab.
 */
export function DrivingBarMark({ state, tabId }: { state: BrowserState; tabId: number }) {
  const closed = useDrivingBarClosed(state, tabId);
  const text = drivingBarText(state, tabId);
  if (text === null || !closed) return null;
  const userHolds = leaseOfTab(state, tabId)?.control === "user";
  return (
    <ToolButton
      label={text}
      ink={userHolds ? toneInk.attention : toneInk.busy}
      onClick={() => showDrivingBar(tabId)}
      data-testid="builtin-browser-bar-mark"
    >
      {userHolds ? <HandIcon /> : <BotIcon />}
    </ToolButton>
  );
}
