/**
 * Top-right dock switcher of the chat toolbar (Codex-style): two icon toggles — pull
 * open the bottom dock, pull open the right dock — drawn as kit `Toggle`s (one, for the merged
 * bottom surface, below the 1024px breakpoint)
 * and bound here to the dock store. Opening a dock that has no tabs yet lands on its start page
 * (what can open there); everything element-specific — the tab strips, each dock's "+" menu, the
 * start pages — lives on the dock surfaces themselves (features/dock).
 *
 * While a subagent waits for the person, an hourglass rides the toggle of the dock
 * that holds the agents tab (the right one while the panel is closed — the default edge panels open
 * on), and a press that opens the dock goes to the question. A crossed-out eye says that a right
 * dock this conversation has open is kept back for want of room (`isDockKeptBack`).
 */
import {
  useSyncExternalStore,
  type ComponentProps,
  type ComponentType,
  type SVGProps,
} from "react";
import { EyeOffIcon, PanelBottomIcon, PanelRightIcon } from "lucide-react";
import { Toggle, Tooltip, TooltipContent, TooltipTrigger } from "@prismshadow/penguin-kit";

import { CommandKbd, CornerIcon, CornerStatus, S } from "@prismshadow/penguin-web/internal";

import {
  dockVersion,
  isDockKeptBack,
  isDockVisible,
  isNarrow,
  mergedDockOpen,
  panelDock,
  panelTabKey,
  subscribeDock,
  toggleDock,
  toggleMergedView,
  type DockPosition,
  useOwnDocks,
} from "../dock";
import type { SubagentQuestions } from "../lib/waiting-subagents";

/** Over the corner of the icon, which has room beside it in its button. */
const ON_ICON = "end-1";

/**
 * One panel toggle: an icon-only kit Toggle, pressed while its panel is on screen, named by its
 * label and hinted by its tooltip (the label with its shortcut's keys). An
 * unavailable one stays focusable and hoverable, so the reason can be read, and does nothing.
 * What waits behind it is an hourglass on its corner, a panel that is kept back a crossed-out eye;
 * the one place shows what waits first. Its name and tooltip say both.
 */
function PanelToggle({
  testId,
  label,
  command,
  icon: Icon,
  active,
  pending = false,
  keptBack = false,
  unavailable = false,
  onToggle,
}: {
  testId: string;
  label: string;
  command: ComponentProps<typeof CommandKbd>["id"];
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  active: boolean;
  /** A subagent behind this toggle waits for the person. */
  pending?: boolean;
  keptBack?: boolean;
  unavailable?: boolean;
  onToggle: () => void;
}) {
  const notes = [pending && S.dock.launcherPending, keptBack && S.dock.rightDockKept]
    .filter(Boolean)
    .map((note) => ` · ${note}`)
    .join("");
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Toggle
            size="sm"
            aria-label={`${label}${notes}`}
            data-testid={testId}
            pressed={active}
            aria-disabled={unavailable || undefined}
            onPressedChange={() => {
              if (!unavailable) onToggle();
            }}
            // Turning unavailable fades it back, with the press fills (DESIGN.md §Motion). The ring is
            // inset: the last switch ends where the page is cut.
            className={`relative shrink-0 focus-visible:ring-inset focus-visible:ring-offset-0 transition-[color,background-color,border-color,box-shadow,opacity] duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast) ${unavailable ? "opacity-50" : ""}`}
          />
        }
      >
        <Icon aria-hidden />
        {pending ? (
          <CornerStatus status="pending" className={ON_ICON} />
        ) : (
          keptBack && <CornerIcon icon={EyeOffIcon} className={ON_ICON} />
        )}
      </TooltipTrigger>
      <TooltipContent>
        {label} <CommandKbd id={command} />
        {notes}
      </TooltipContent>
    </Tooltip>
  );
}

export interface DockTogglesProps {
  /** Subagents that wait for the person; null while none does. */
  agents: SubagentQuestions | null;
}

/** The switches in the window's top row, at its end on every page with panels (window-chrome.css). */
export function PanelSwitches(props: DockTogglesProps) {
  return (
    <div data-no-drag="" data-panel-switches="" className="panel-switches">
      <DockToggles {...props} />
    </div>
  );
}

export function DockToggles({ agents }: DockTogglesProps) {
  useSyncExternalStore(subscribeDock, dockVersion);
  // The mark follows the agents tab's dock (a panel opened beside the conversation sits there under
  // its page's key); with the panel closed it sits on the right toggle, the edge the panel opens on.
  const agentsTab = panelTabKey("agents");
  const agentsDock: DockPosition = (agentsTab ? panelDock(agentsTab) : null) ?? "right";
  const pending = agents !== null;
  /** A closed dock that wears the mark opens on the question; else the toggle does what it does. */
  const press = (open: boolean, marked: boolean, toggle: () => void) => () => {
    if (!open && marked && agents) agents.onShow();
    else toggle();
  };
  const rightOpen = useOwnDocks(isDockVisible("right"));
  const bottomOpen = useOwnDocks(isDockVisible("bottom"));
  const mergedOpen = useOwnDocks(mergedDockOpen());
  const rightKept = useOwnDocks(isDockKeptBack());

  // Below the breakpoint both docks are one bottom surface: one toggle for it, pressed while
  // that surface is up, carrying the mark wherever the agents tab lives.
  if (isNarrow()) {
    return (
      <div data-testid="panels-toolbar" className="flex shrink-0 items-center gap-1">
        <PanelToggle
          testId="dock-toggle-bottom"
          label={S.dock.bottomDock}
          command="dock.toggleBottom"
          icon={PanelBottomIcon}
          active={mergedOpen}
          pending={pending}
          keptBack={rightKept}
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
        command="dock.toggleBottom"
        icon={PanelBottomIcon}
        active={bottomOpen}
        pending={pending && agentsDock === "bottom"}
        onToggle={press(bottomOpen, agentsDock === "bottom", () => toggleDock("bottom"))}
      />
      <PanelToggle
        testId="dock-toggle-right"
        label={S.dock.rightDock}
        command="dock.toggleRight"
        icon={PanelRightIcon}
        active={rightOpen}
        pending={pending && agentsDock === "right"}
        keptBack={rightKept}
        onToggle={press(rightOpen, agentsDock === "right", () => toggleDock("right"))}
      />
    </div>
  );
}
