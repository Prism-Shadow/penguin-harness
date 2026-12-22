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
 *
 * The new-chat draft has no toolbar, and the one panel it has a use for is Files, on the folder
 * picked there: `FilesPanelToggle` is the same toggle, for that one panel, beside the draft's
 * Workspace pill.
 */
import { useSyncExternalStore, type ComponentType, type SVGProps } from "react";
import { PanelBottomIcon, PanelRightIcon, PanelRightOpenIcon } from "lucide-react";
import { Toggle, Tooltip, TooltipContent, TooltipTrigger } from "@prismshadow/penguin-kit";

import { S, useShortcutTitle } from "@prismshadow/penguin-web/internal";

import {
  dockVersion,
  isDockKeptBack,
  isDockVisible,
  isNarrow,
  isTabShown,
  mergedDockOpen,
  openPanel,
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
 * The pending dot is the warning tone, the kept-back one quiet; the name says what the dot does. A
 * pending approval goes first.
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
  const note = pending ? S.dock.launcherPending : keptBack ? S.dock.rightDockKept : null;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Toggle
            size="sm"
            aria-label={note === null ? label : `${label} · ${note}`}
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
        {note !== null && (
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
}

export function DockToggles({ agentsPending }: DockTogglesProps) {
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
          tooltip={bottomTitle}
          icon={PanelBottomIcon}
          active={mergedOpen}
          pending={agentsPending}
          onToggle={toggleMergedView}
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
        pending={agentsPending && pendingDock === "bottom"}
        onToggle={() => toggleDock("bottom")}
      />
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

/**
 * The dock's Files panel, from the new-chat draft: pressed while the panel is on screen, it puts
 * that panel's dock away; otherwise it brings the panel up where it lives (the right dock the
 * first time). A temporary Workspace has no directory until the first message makes one, so
 * there the toggle has nothing to open and says so.
 *
 * One of the composer tray's quiet text pickers (the tray draws it). On a narrow tray (below 26rem,
 * a phone) it shows its mark alone, so the machine at the row's end stays in view; its name stays
 * its accessible name.
 */
export function FilesPanelToggle({ available }: { available: boolean }) {
  useSyncExternalStore(subscribeDock, dockVersion);
  const label = panelLabel("workspace");
  const shown = available && isTabShown("workspace");
  const toggle = () => {
    const home = panelDock("workspace");
    if (shown && home !== null) toggleDock(home);
    else openPanel("workspace");
  };
  // A picker with its words, as the Agent and Workspace beside it: the panel mark, not a second
  // folder, tells it from the Workspace's folder.
  const pill = (
    <Toggle
      variant="outline"
      size="sm"
      data-testid="dock-toggle-files"
      pressed={shown}
      aria-disabled={!available || undefined}
      onPressedChange={() => {
        if (available) toggle();
      }}
      aria-label={label}
      // On a narrow row its words leave and the capsule is round, as one with a mark alone.
      className={`shrink-0 transition-[color,background-color,border-color,box-shadow,opacity] duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast) @max-[26rem]/tray:w-8 @max-[26rem]/tray:px-0 ${available ? "" : "opacity-50"}`}
    >
      <PanelRightOpenIcon aria-hidden />
      <span className="@max-[26rem]/tray:hidden">{label}</span>
    </Toggle>
  );
  // One element either way, so turning available fades it rather than swapping the button; the
  // tooltip only has words while there is nothing to open.
  return (
    <Tooltip>
      <TooltipTrigger render={pill} />
      {!available && <TooltipContent>{S.files.draftTemporary}</TooltipContent>}
    </Tooltip>
  );
}
