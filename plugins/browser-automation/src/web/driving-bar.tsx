/**
 * The bar above a page an agent's turn holds, there the whole time the turn holds the tab and
 * gone when it lets go. It lies in the panel's layout between the toolbar and the page, so it
 * never covers what the agent works on, and it is a notice strip like every band across a panel.
 * It is one line of one height in every state (the notice's `singleLine`): the page under it moves
 * once when the bar comes, never again when the user takes control, hands back, or has no button.
 *
 * - The agent holds the tab: what it is doing ("Agent is clicking"), or that it uses this tab
 *   between its commands, with "Take control" while the user's input is blocked. With "Let me use
 *   the browser while the Agent drives" on, nothing is blocked and there is no control to take, so
 *   the bar only says what the agent is doing.
 * - The user took control: that Agent is waiting, with "Hand back to Agent".
 *
 * A press the shield kept from the page (shield-presses.ts) brings the bar in again, pointing at
 * its button.
 */
import { useSyncExternalStore } from "react";
import { ICONS, Notice } from "@prismshadow/penguin-ui";
import type { BrowserState } from "./browser-state";
import { agentHoldsAlone, leaseOfTab } from "./browser-state";
import { switchTabControl } from "./browser-actions";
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

export function DrivingBar({ state, tabId }: { state: BrowserState; tabId: number }) {
  const presses = useSyncExternalStore(
    subscribeShieldPresses,
    () => shieldPresses(tabId),
    () => 0,
  );
  const text = drivingBarText(state, tabId);
  if (text === null) return null;
  const userHolds = leaseOfTab(state, tabId)?.control === "user";
  const action = userHolds
    ? { label: S.builtinBrowser.handBack, onClick: () => void switchTabControl(tabId, "agent") }
    : agentHoldsAlone(state, tabId)
      ? { label: S.builtinBrowser.takeControl, onClick: () => void switchTabControl(tabId, "user") }
      : undefined;
  return (
    <div
      key={presses}
      data-testid="builtin-browser-driving-bar"
      data-control={userHolds ? "user" : "agent"}
      {...(presses > 0 ? { "data-presence": "enter", "data-side": "top" } : {})}
      className="shrink-0"
    >
      <Notice
        tone={userHolds ? "attention" : "neutral"}
        variant="strip"
        glyph={userHolds ? ICONS.hand : ICONS.robot}
        role="status"
        singleLine
        {...(action !== undefined ? { action } : {})}
      >
        {text}
      </Notice>
    </div>
  );
}
