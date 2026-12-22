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
 * nested approval discoverable while the panel is off screen.
 *
 * The capsules over the composer have a use for one panel, Files, on the folder named there:
 * `FilesPanelToggle` is the same toggle for that panel alone.
 */
import { useSyncExternalStore, type ComponentType, type SVGProps } from "react";
import { FolderIcon, PanelBottomIcon, PanelRightIcon, PanelRightOpenIcon } from "lucide-react";
import { Toggle, Tooltip, TooltipContent, TooltipTrigger } from "@prismshadow/penguin-kit";

import { S, useShortcutTitle } from "@prismshadow/penguin-web/internal";

import {
  dockVersion,
  isDockVisible,
  isNarrow,
  isPanelShown,
  mergedDockOpen,
  openPanel,
  panelDock,
  subscribeDock,
  toggleDock,
  toggleMergedView,
  togglePanelShown,
  type DockPosition,
  panelLabel,
} from "../dock";

/**
 * One panel toggle: an icon-only kit Toggle, pressed while its panel is on screen, named by its
 * label and hinted by its tooltip (the label with its shortcut, or why it cannot open). An
 * unavailable one stays focusable and hoverable, so the reason can be read, and does nothing.
 * The pending dot is the warning tone, with the same words for screen readers.
 */
function PanelToggle({
  testId,
  label,
  tooltip,
  icon: Icon,
  active,
  pending = false,
  unavailable = false,
  onToggle,
}: {
  testId: string;
  label: string;
  tooltip: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  active: boolean;
  pending?: boolean;
  unavailable?: boolean;
  onToggle: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Toggle
            size="sm"
            aria-label={label}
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
        {pending && (
          <>
            <span aria-hidden className="absolute top-1 right-1 size-1.5 rounded-full bg-warning" />
            <span className="sr-only">{S.dock.launcherPending}</span>
          </>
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
          active={mergedDockOpen()}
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
        active={isDockVisible("bottom")}
        pending={agentsPending && pendingDock === "bottom"}
        onToggle={() => toggleDock("bottom")}
      />
      <PanelToggle
        testId="dock-toggle-right"
        label={S.dock.rightDock}
        tooltip={rightTitle}
        icon={PanelRightIcon}
        active={isDockVisible("right")}
        pending={agentsPending && pendingDock === "right"}
        onToggle={() => toggleDock("right")}
      />
    </div>
  );
}

/**
 * How a folder's capsule gives way on a narrow row: its name truncates, down to a few letters that
 * still tell one folder from another (`picker`: with a chevron beside them). Past that the row
 * scrolls sideways. A short name keeps its width.
 */
export function folderCapsuleClass(name: string, picker = false): string {
  if (name.length <= 4) return "max-w-56";
  return picker ? "max-w-56 min-w-26 shrink" : "max-w-56 min-w-20 shrink";
}

/**
 * The dock's Files panel, from the capsules over the composer: pressed while the panel is on
 * screen, it puts that panel's dock away; otherwise it brings the panel up where it lives (the
 * right dock the first time).
 *
 * In a conversation it is the Workspace's own capsule: it names the folder whose files it opens
 * (`folder`, with the whole `path` in its tooltip). On the home the Workspace's capsule opens the
 * folder picker, so this one stands beside it under the panel's name, once a folder is picked (a
 * temporary Workspace has no directory until the first message makes one). There, on a narrow row
 * (below 26rem, a phone), it shows its mark alone; its name stays its accessible name.
 */
export function FilesPanelToggle({ folder, path }: { folder?: string; path?: string }) {
  useSyncExternalStore(subscribeDock, dockVersion);
  const label = panelLabel("workspace");
  const toggle = (
    <Toggle
      variant="outline"
      size="sm"
      data-testid="dock-toggle-files"
      pressed={isPanelShown("workspace")}
      onPressedChange={() => {
        if (!togglePanelShown("workspace")) openPanel("workspace");
      }}
      // The name starts with the words on the capsule, so saying them reaches it (WCAG 2.5.3).
      aria-label={folder === undefined ? label : `${folder}, ${label}`}
      className={
        folder === undefined
          ? "@max-[26rem]/tray:w-8 @max-[26rem]/tray:px-0"
          : folderCapsuleClass(folder)
      }
    >
      {folder === undefined ? (
        <>
          {/* The panel's mark, not a second folder: the Workspace's capsule beside it has that. */}
          <PanelRightOpenIcon aria-hidden />
          <span className="@max-[26rem]/tray:hidden">{label}</span>
        </>
      ) : (
        <>
          <FolderIcon aria-hidden />
          <span className="min-w-0 truncate">{folder}</span>
        </>
      )}
    </Toggle>
  );
  if (folder === undefined) return toggle;
  return (
    <Tooltip>
      <TooltipTrigger render={toggle} />
      <TooltipContent className="max-w-96">
        {label}
        {path && <span className="font-mono wrap-anywhere"> {path}</span>}
      </TooltipContent>
    </Tooltip>
  );
}
