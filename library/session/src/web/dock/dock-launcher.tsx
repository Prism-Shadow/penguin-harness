/**
 * The floating launcher for the workbench: the kit's `FloatingBall` over the chat body while no
 * dock surface is up, so the dock's panels stay discoverable for a user who never notices the
 * toolbar's toggle. Pressing the ball opens the kit's `DropdownMenu` of the conversation's
 * shortcuts (the panels the registry offers here, the terminal among them), each with its icon,
 * its name and the keys bound to it; picking one opens its panel — in the right dock on a wide
 * window, in the merged bottom surface on a narrow one, which makes that surface visible and
 * unmounts the launcher. The menu's last row puts the launcher away for good, remembered as a
 * global preference and turned back on from Appearance settings.
 *
 * The ball is the kit's: it drags anywhere in the body and settles against the nearer side, and
 * its × (or a drop on an edge) tucks it into a handle on that edge. Where it rests up and down is
 * a global preference (a ratio of the body's height). The menu is the kit's too: the arrow keys
 * walk it, Esc and a press elsewhere close it and return focus to the ball. A pending approval
 * inside a subagent puts a warning dot on the ball and on the Agents row.
 *
 * Mounted inside the chat body, the region between the toolbar and the composer, which the ball's
 * area fills: that is what keeps it off both.
 */
import { useCallback, useState, useSyncExternalStore } from "react";
import { LayoutGridIcon } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  FloatingBall,
  FloatingBallTrigger,
  StatusDot,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  type FloatingBallValue,
} from "@prismshadow/penguin-kit";

import { S } from "@prismshadow/penguin-web/internal";
import { useSessionPanelOpener } from "./session-panel-opener";
import { ShortcutKeys, useSessionShortcuts } from "./session-shortcuts";
import { useDockPanels } from "./panel-registry";
import { dockVersion, isDockVisible, isNarrow, subscribeDock } from "./dock-state";
import {
  launcherHiddenVersion,
  readLauncherHidden,
  readLauncherRatio,
  shouldShowLauncher,
  subscribeLauncherHidden,
  writeLauncherRatio,
} from "./dock-launcher-state";

export interface DockLauncherProps {
  /** A pending approval inside a subagent: the warning dot rides the ball and the agents entry. */
  agentsPending: boolean;
}

/** Renders the ball while no dock surface holds its room and the user has not put it away. */
export function DockLauncher({ agentsPending }: DockLauncherProps) {
  useSessionPanelOpener();
  useSyncExternalStore(subscribeDock, dockVersion);
  useSyncExternalStore(subscribeLauncherHidden, launcherHiddenVersion);
  const narrow = isNarrow();
  const visible = shouldShowLauncher({
    rightDockVisible: isDockVisible("right"),
    bottomDockVisible: isDockVisible("bottom"),
    narrow,
    hidden: readLauncherHidden(),
  });
  if (!visible) return null;
  return <FloatingLauncher agentsPending={agentsPending} narrow={narrow} />;
}

function FloatingLauncher({
  agentsPending,
  narrow,
}: {
  agentsPending: boolean;
  /** Below the breakpoint the docks merge, so an entry names no dock and lets the store pick. */
  narrow: boolean;
}) {
  // The panels offered here, in registry order (the built-in browser only in the desktop app's
  // own window): one menu row each, then the row that puts the launcher away.
  const panels = useDockPanels();
  const shortcuts = useSessionShortcuts(panels, narrow ? undefined : "right", {
    hideEntry: true,
  });

  // Where the ball rests: its height is the stored preference, its side and whether it is tucked
  // last for this mount. On a phone it starts tucked into its edge handle: the transcript runs
  // edge to edge there, and a resting ball would cover a line of it (an approval's command, a
  // reply). The handle brings it out.
  const [ball, setBall] = useState<FloatingBallValue>(() => ({
    side: "right",
    y: readLauncherRatio(),
    tucked: narrow,
  }));
  const [prevNarrow, setPrevNarrow] = useState(narrow);
  const [desktopTucked, setDesktopTucked] = useState(false);
  const onBallChange = useCallback((next: FloatingBallValue) => {
    setBall(next);
    writeLauncherRatio(next.y);
  }, []);

  // The menu opens from the ball's own click, which the kit's ball drops after a drag; the menu's
  // press-to-open on the trigger would open it under every drag.
  const [open, setOpen] = useState(false);
  // The ball's name shows as a hint on hover and focus, but not over its own menu, nor while a
  // press may be dragging the ball.
  const [pressed, setPressed] = useState(false);

  if (prevNarrow !== narrow) {
    setPrevNarrow(narrow);
    setOpen(false);
    if (narrow) {
      setDesktopTucked(ball.tucked);
      setBall((prev) => (prev.tucked ? prev : { ...prev, tucked: true }));
    } else {
      setBall((prev) =>
        prev.tucked === desktopTucked ? prev : { ...prev, tucked: desktopTucked },
      );
    }
  }

  const opens = shortcuts.filter((entry) => entry.key !== "hide");
  const hide = shortcuts.find((entry) => entry.key === "hide");
  const label = agentsPending ? `${S.dock.launcher} · ${S.dock.launcherPending}` : S.dock.launcher;

  return (
    <div data-testid="dock-launcher" data-fan={open ? "open" : "closed"} className="contents">
      <FloatingBall value={ball} onValueChange={onBallChange}>
        <DropdownMenu
          open={open}
          onOpenChange={(next, details) => {
            if (details.reason !== "trigger-press") setOpen(next);
          }}
        >
          <Tooltip disabled={open || pressed}>
            <TooltipTrigger
              render={
                <DropdownMenuTrigger
                  render={
                    <FloatingBallTrigger
                      aria-label={label}
                      data-testid="dock-launcher-ball"
                      className="relative"
                      onClick={() => setOpen((was) => !was)}
                      onPointerDown={() => {
                        setPressed(true);
                        window.addEventListener("pointerup", () => setPressed(false), {
                          once: true,
                        });
                      }}
                    />
                  }
                />
              }
            >
              <LayoutGridIcon />
              {agentsPending && (
                <StatusDot
                  status="warning"
                  aria-hidden
                  className="absolute top-1 right-1 size-2.5 ring-2 ring-background"
                />
              )}
            </TooltipTrigger>
            <TooltipContent side={ball.side === "right" ? "left" : "right"}>{label}</TooltipContent>
          </Tooltip>
          <DropdownMenuContent
            data-testid="dock-launcher-fan"
            aria-label={S.dock.launcherPanels}
            side={ball.side === "right" ? "left" : "right"}
            align="center"
            sideOffset={8}
            className="w-56"
          >
            {opens.map((entry) => (
              <DropdownMenuItem
                key={entry.key}
                data-testid={`dock-launcher-open-${entry.key}`}
                onClick={entry.choose}
              >
                {entry.icon}
                {entry.label}
                {entry.key === "agents" && agentsPending && (
                  <StatusDot status="warning" aria-label={S.dock.launcherPending} />
                )}
                {entry.shortcut !== undefined && <ShortcutKeys id={entry.shortcut} />}
              </DropdownMenuItem>
            ))}
            {hide !== undefined && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem data-testid="dock-launcher-hide" onClick={hide.choose}>
                  {hide.icon}
                  {hide.label}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </FloatingBall>
    </div>
  );
}
