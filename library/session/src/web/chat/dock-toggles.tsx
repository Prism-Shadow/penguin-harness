/**
 * Top-right dock switcher of the chat toolbar (Codex-style): two icon toggles — pull
 * open the bottom dock, pull open the right dock — drawn as kit `Toggle`s (one, for the merged
 * bottom surface, below the 1024px breakpoint)
 * and bound here to the dock store. Opening a dock that has no tabs yet lands on its start page
 * (what can open there); everything element-specific — the tab strips, each dock's "+" menu, the
 * start pages — lives on the dock surfaces themselves (features/dock).
 *
 * While a subagent waits for the person, the sidebar's mark for that rides the toggle of the dock
 * that holds the agents tab (the right one while the panel is closed — the default edge panels open
 * on), and a press that opens the dock goes to the question.
 */
import { useSyncExternalStore, type ComponentType, type SVGProps } from "react";
import { PanelBottomIcon, PanelRightIcon } from "lucide-react";
import { Toggle, Tooltip, TooltipContent, TooltipTrigger } from "@prismshadow/penguin-kit";

import { S, useShortcutTitle } from "@prismshadow/penguin-web/internal";

import {
  dockVersion,
  isDockVisible,
  isNarrow,
  mergedDockOpen,
  panelDock,
  panelTabKey,
  subscribeDock,
  toggleDock,
  toggleMergedView,
  type DockPosition,
  panelLabel,
  useOwnDocks,
} from "../dock";
import { WaitingMark, waitingWords } from "../lib/waiting-mark";
import type { SubagentQuestions } from "./waiting-subagents";

/**
 * One panel toggle: an icon-only kit Toggle, pressed while its panel is on screen, named by its
 * label and hinted by its tooltip (the label with its shortcut, or why it cannot open). An
 * unavailable one stays focusable and hoverable, so the reason can be read, and does nothing.
 * The mark of a waiting subagent says how many calls wait, in the hint and to a screen reader.
 */
function PanelToggle({
  testId,
  label,
  tooltip,
  icon: Icon,
  active,
  waiting = 0,
  unavailable = false,
  onToggle,
}: {
  testId: string;
  label: string;
  tooltip: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  active: boolean;
  /** Calls of subagents that wait for an answer behind this toggle. */
  waiting?: number;
  unavailable?: boolean;
  onToggle: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Toggle
            size="sm"
            aria-label={waiting > 0 ? `${label} · ${waitingWords(waiting)}` : label}
            data-testid={testId}
            pressed={active}
            aria-disabled={unavailable || undefined}
            onPressedChange={() => {
              if (!unavailable) onToggle();
            }}
            // Turning unavailable fades it back, with the press fills (DESIGN.md §Motion).
            className={`relative shrink-0 transition-[color,background-color,border-color,box-shadow,opacity] duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast) ${unavailable ? "opacity-50" : ""}`}
          />
        }
      >
        <Icon aria-hidden />
        {waiting > 0 && (
          <span aria-hidden data-slot="waiting" className="absolute top-0.5 right-0.5 flex">
            <WaitingMark size={11} />
          </span>
        )}
      </TooltipTrigger>
      <TooltipContent>
        {waiting > 0 ? `${tooltip} · ${waitingWords(waiting)}` : tooltip}
      </TooltipContent>
    </Tooltip>
  );
}

export interface DockTogglesProps {
  /** Subagents that wait for the person; null while none does. */
  agents: SubagentQuestions | null;
}

export function DockToggles({ agents }: DockTogglesProps) {
  useSyncExternalStore(subscribeDock, dockVersion);
  // The mark follows the agents tab's dock (a panel opened beside the conversation sits there under
  // its page's key); with the panel closed it sits on the right toggle, the edge the panel opens on.
  const agentsTab = panelTabKey("agents");
  const agentsDock: DockPosition = (agentsTab && panelDock(agentsTab)) ?? "right";
  const waiting = agents?.count ?? 0;
  /** A closed dock that wears the mark opens on the question; else the toggle does what it does. */
  const press = (open: boolean, marked: boolean, toggle: () => void) => () => {
    if (!open && marked && agents) agents.onShow();
    else toggle();
  };
  const rightOpen = useOwnDocks(isDockVisible("right"));
  const bottomOpen = useOwnDocks(isDockVisible("bottom"));
  const mergedOpen = useOwnDocks(mergedDockOpen());

  const bottomTitle = useShortcutTitle(S.dock.bottomDock, "dock.toggleBottom");
  const rightTitle = useShortcutTitle(S.dock.rightDock, "dock.toggleRight");

  // Below the breakpoint both docks are one bottom surface: one toggle for it, pressed while
  // that surface is up, carrying the mark wherever the agents tab lives.
  if (isNarrow()) {
    return (
      <div data-testid="panels-toolbar" className="flex shrink-0 items-center gap-1">
        <PanelToggle
          testId="dock-toggle-bottom"
          label={S.dock.bottomDock}
          tooltip={bottomTitle}
          icon={PanelBottomIcon}
          active={mergedOpen}
          waiting={waiting}
          onToggle={press(mergedOpen, true, toggleMergedView)}
        />
      </div>
    );
  }

  // Hiding a dock keeps every body mounted (dock-panel.tsx renders it at zero size), so a tab
  // holding unsaved work has nothing to lose and nothing to ask.
  return (
    <div data-testid="panels-toolbar" className="flex shrink-0 items-center gap-1">
      <PanelToggle
        testId="dock-toggle-bottom"
        label={S.dock.bottomDock}
        tooltip={bottomTitle}
        icon={PanelBottomIcon}
        active={bottomOpen}
        waiting={agentsDock === "bottom" ? waiting : 0}
        onToggle={press(bottomOpen, agentsDock === "bottom", () => toggleDock("bottom"))}
      />
      <PanelToggle
        testId="dock-toggle-right"
        label={S.dock.rightDock}
        tooltip={rightTitle}
        icon={PanelRightIcon}
        active={rightOpen}
        waiting={agentsDock === "right" ? waiting : 0}
        onToggle={press(rightOpen, agentsDock === "right", () => toggleDock("right"))}
      />
    </div>
  );
}
