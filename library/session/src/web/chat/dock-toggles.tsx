/**
 * Top-right dock switcher of the chat toolbar (Codex-style): two icon toggles — pull
 * open the bottom dock, pull open the right dock — drawn as kit `Toggle`s (one, for the merged
 * bottom surface, below the 1024px breakpoint)
 * and bound here to the dock store. Opening a dock that has no tabs yet lands on its start page
 * (what can open there); everything element-specific — the tab strips, each dock's "+" menu, the
 * start pages — lives on the dock surfaces themselves (features/dock).
 *
 * The pending-approval amber dot rides the toggle of the dock that holds the agents tab
 * (the right one while the panel is closed — the default edge panels open on), keeping a
 * nested approval discoverable while the panel is off screen. A quiet dot says that a right dock
 * this conversation has open is kept back for want of room (`isDockKeptBack`).
 */
import { useSyncExternalStore, type ComponentType, type SVGProps } from "react";
import { PanelBottomIcon, PanelRightIcon } from "lucide-react";
import { Toggle, Tooltip, TooltipContent, TooltipTrigger } from "@prismshadow/penguin-kit";

import { S, useShortcutTitle } from "@prismshadow/penguin-web/internal";

import {
  dockVersion,
  isDockKeptBack,
  isDockVisible,
  isNarrow,
  mergedDockOpen,
  panelDock,
  subscribeDock,
  toggleDock,
  toggleMergedView,
  type DockPosition,
  panelLabel,
  useOwnDocks,
} from "../dock";

/**
 * One panel toggle: an icon-only kit Toggle, pressed while its panel is on screen, named by its
 * label and hinted by its tooltip (the label with its shortcut, or why it cannot open). An
 * unavailable one stays focusable and hoverable, so the reason can be read, and does nothing.
 * The pending dot is the warning tone, the kept-back one quiet; the one dot shows what is pending
 * first, and the name says both.
 */
function PanelToggle({
  testId,
  label,
  tooltip,
  icon: Icon,
  active,
  pending = false,
  keptBack = false,
  unavailable = false,
  onToggle,
}: {
  testId: string;
  label: string;
  tooltip: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  active: boolean;
  pending?: boolean;
  keptBack?: boolean;
  unavailable?: boolean;
  onToggle: () => void;
}) {
  const name = [label, pending && S.dock.launcherPending, keptBack && S.dock.rightDockKept];
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Toggle
            size="sm"
            aria-label={name.filter(Boolean).join(" · ")}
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
        {(pending || keptBack) && (
          <span
            aria-hidden
            className={`absolute top-1 right-1 size-1.5 rounded-full ${pending ? "bg-warning" : "bg-muted-foreground"}`}
          />
        )}
      </TooltipTrigger>
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  );
}

export interface DockTogglesProps {
  /** A pending approval inside a subagent: amber dot beside the agents tab's dock toggle. */
  agentsPending: boolean;
  /** Without the bottom dock's own button. */
  rightOnly?: boolean;
}

/** New chat has no bar for the buttons: the right dock's stands there while it is kept back. */
export function KeptBackToggle() {
  useSyncExternalStore(subscribeDock, dockVersion);
  if (!useOwnDocks(isDockKeptBack())) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-raised flex h-(--pane-header-height) items-center justify-end pe-[calc(var(--window-row-inset-end,0px)+--spacing(4))] *:pointer-events-auto">
      <DockToggles agentsPending={false} rightOnly />
    </div>
  );
}

export function DockToggles({ agentsPending, rightOnly = false }: DockTogglesProps) {
  useSyncExternalStore(subscribeDock, dockVersion);
  // The dot follows the agents tab's dock; with the panel closed it sits on the right
  // toggle — the edge the panel opens on.
  const pendingDock: DockPosition = panelDock("agents") ?? "right";
  const rightOpen = useOwnDocks(isDockVisible("right"));
  const bottomOpen = useOwnDocks(isDockVisible("bottom"));
  const mergedOpen = useOwnDocks(mergedDockOpen());
  const rightKept = useOwnDocks(isDockKeptBack());

  const bottomTitle = useShortcutTitle(S.dock.bottomDock, "dock.toggleBottom");
  const rightTitle = useShortcutTitle(S.dock.rightDock, "dock.toggleRight");

  // Below the breakpoint both docks are one bottom surface: one toggle for it, pressed while
  // that surface is up, carrying the dot wherever the agents tab lives.
  if (isNarrow()) {
    return (
      <div data-testid="panels-toolbar" className="flex shrink-0 items-center gap-1">
        <PanelToggle
          testId="dock-toggle-bottom"
          label={S.dock.bottomDock}
          tooltip={rightKept ? `${bottomTitle} · ${S.dock.rightDockKept}` : bottomTitle}
          icon={PanelBottomIcon}
          active={mergedOpen}
          pending={agentsPending}
          keptBack={rightKept}
          onToggle={toggleMergedView}
        />
      </div>
    );
  }

  // Hiding a dock keeps every body mounted (dock-panel.tsx renders it at zero size), so a tab
  // holding unsaved work has nothing to lose and nothing to ask.
  return (
    <div data-testid="panels-toolbar" className="flex shrink-0 items-center gap-1">
      {!rightOnly && (
        <PanelToggle
          testId="dock-toggle-bottom"
          label={S.dock.bottomDock}
          tooltip={bottomTitle}
          icon={PanelBottomIcon}
          active={bottomOpen}
          pending={agentsPending && pendingDock === "bottom"}
          onToggle={() => toggleDock("bottom")}
        />
      )}
      <PanelToggle
        testId="dock-toggle-right"
        label={S.dock.rightDock}
        tooltip={rightKept ? `${rightTitle} · ${S.dock.rightDockKept}` : rightTitle}
        icon={PanelRightIcon}
        active={rightOpen}
        pending={agentsPending && pendingDock === "right"}
        keptBack={rightKept}
        onToggle={() => toggleDock("right")}
      />
    </div>
  );
}
