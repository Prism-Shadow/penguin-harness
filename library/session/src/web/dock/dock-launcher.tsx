/**
 * The floating launcher: the kit's `FloatingBall` over the chat body while no dock is up, so the
 * panels are found by someone who never notices the toolbar's toggle. Its menu lists the
 * conversation's shortcuts and, last, puts the launcher away for good (Appearance brings it back).
 * How far down it rests is a global preference. A pending approval inside a subagent marks the ball
 * and the Agents row. The chat body between the toolbar and the composer is its area.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import { LayoutGridIcon } from "lucide-react";
import {
  CornerMark,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  FloatingBall,
  FloatingBallTrigger,
  StatusIcon,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  usePresence,
  type FloatingBallValue,
} from "@prismshadow/penguin-kit";

import { S } from "@prismshadow/penguin-web/internal";
import type { SubagentQuestions } from "../lib/waiting-subagents";
import { useSessionPanelOpener } from "./session-panel-opener";
import { ShortcutKeys, useSessionShortcuts } from "./session-shortcuts";
import { useDockOwner, useOwnDocks } from "./dock-owner";
import { useDockPanels } from "./panel-registry";
import { dockVersion, isDockKeptBack, isDockVisible, isNarrow, subscribeDock } from "./dock-state";
import {
  launcherHiddenVersion,
  readLauncherHidden,
  readLauncherRatio,
  shouldShowLauncher,
  subscribeLauncherHidden,
  writeLauncherRatio,
} from "./dock-launcher-state";
import { launcherColumnClearance } from "./launcher-geometry";
import { dockTransitionMs } from "./use-dock-mount";
import { ToolIcon, useMenuIconsRead } from "./tool-icon";

export interface DockLauncherProps {
  /** A subagent waits for the person: the ball and the agents entry say so. */
  agents: SubagentQuestions | null;
  /** The pane holding it has the focus: only then its Session's panels are opened from here. */
  active?: boolean;
}

/** The Session's panel opener, only while the ball's pane has the focus. */
function PanelOpener(): null {
  useSessionPanelOpener();
  return null;
}

/** Renders the ball while no dock surface holds its room and the user has not put it away. */
export function DockLauncher({ agents, active = true }: DockLauncherProps) {
  useSyncExternalStore(subscribeDock, dockVersion);
  useSyncExternalStore(subscribeLauncherHidden, launcherHiddenVersion);
  const narrow = isNarrow();
  // By the docks of its own conversation, not of one opened in between, so the ball comes back with
  // its page where it stood.
  const own = useOwnDocks(
    shouldShowLauncher({
      rightDockVisible: isDockVisible("right"),
      bottomDockVisible: isDockVisible("bottom"),
      rightDockKeptBack: isDockKeptBack(),
      narrow,
      hidden: readLauncherHidden(),
    }),
  );
  const live = useDockOwner()?.live !== false;
  const [known, setKnown] = useState(live);
  if (live && !known) setKnown(true);
  const visible = known && own;
  // It fades as it comes and goes, not as its page appears. It comes back once a closing dock has
  // given its room up: in the narrow column before that, it would arrive tucked only to spring out.
  const [shown, setShown] = useState(visible);
  const settled = useRef(known);
  if (shown ? !visible : visible && !settled.current) setShown(visible);
  const wrapRef = useRef<HTMLDivElement>(null);
  const mounted = usePresence(wrapRef, visible && shown, { instant: !settled.current });
  useEffect(() => {
    settled.current = known;
  }, [known]);
  useEffect(() => {
    if (!visible || shown) return;
    const timer = window.setTimeout(() => setShown(true), dockTransitionMs());
    return () => window.clearTimeout(timer);
  }, [visible, shown]);
  return (
    <>
      {active && <PanelOpener />}
      {mounted && (
        <FloatingLauncher
          agents={agents}
          narrow={narrow}
          wrapRef={wrapRef}
          leaving={!(visible && shown)}
        />
      )}
    </>
  );
}

function FloatingLauncher({
  agents,
  narrow,
  wrapRef,
  leaving,
}: {
  agents: SubagentQuestions | null;
  /** The launcher's own layer, which fades as it comes and goes. */
  wrapRef: RefObject<HTMLDivElement | null>;
  /** Below the breakpoint the docks merge, so an entry names no dock and lets the store pick. */
  narrow: boolean;
  /** Fading out on its way away: out of reach while it goes. */
  leaving: boolean;
}) {
  // The panels offered here, in registry order (the built-in browser only in the desktop app's
  // own window): one menu row each, then the row that puts the launcher away.
  const panels = useDockPanels();
  const shortcuts = useSessionShortcuts(panels, narrow ? undefined : "right", {
    hideEntry: true,
  });

  // Where the ball rests: its height is stored, its side and whether it is tucked hold until the
  // app is loaded again. On a phone it starts tucked: the transcript runs edge to edge there.
  const [ball, setBall] = useState<FloatingBallValue>(() => ({
    side: chosen.side,
    y: readLauncherRatio(),
    tucked: narrow || lastCrowded || chosen.tucked,
  }));
  // Wherever the margin beside the transcript's column is narrower than the ball and its gap (about
  // 900-1200px, or a wide sidebar), the ball waits tucked, as on a phone.
  const crowded = useColumnCrowding(wrapRef, ball.side);
  // A leaving ball fades out where it is: its area keeps the size it had, so a dock narrowing the
  // column does not slide it.
  const areaSize = useRef<{ width: number; height: number } | undefined>(undefined);
  useEffect(() => {
    if (!wrapRef.current || leaving || typeof ResizeObserver === "undefined") return;
    const resize = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect;
      if (width > 0 && height > 0) areaSize.current = { width, height };
    });
    resize.observe(wrapRef.current);
    return () => resize.disconnect();
  }, [wrapRef, leaving]);
  const forced = narrow || crowded;
  const [prevForced, setPrevForced] = useState(forced);
  const [desktopTucked, setDesktopTucked] = useState(chosen.tucked);
  const onBallChange = useCallback(
    (next: FloatingBallValue) => {
      setBall(next);
      writeLauncherRatio(next.y);
      chosen = { side: next.side, tucked: forced ? chosen.tucked : next.tucked };
    },
    [forced],
  );

  // The menu opens from the ball's own click, which the kit's ball drops after a drag; the menu's
  // press-to-open on the trigger would open it under every drag.
  const [open, setOpen] = useState(false);
  // Opened with a key it stands on its first entry, which the menu itself knows only of its own press.
  const [byKey, setByKey] = useState(false);
  // The ball's name shows as a hint on hover and focus, but not over its own menu, nor while a
  // press may be dragging the ball.
  const [pressed, setPressed] = useState(false);

  if (prevForced !== forced) {
    setPrevForced(forced);
    setOpen(false);
    if (forced) {
      setDesktopTucked(ball.tucked);
      setBall((prev) => (prev.tucked ? prev : { ...prev, tucked: true }));
    } else {
      setBall((prev) =>
        prev.tucked === desktopTucked ? prev : { ...prev, tucked: desktopTucked },
      );
    }
  }

  const opens = shortcuts.filter((entry) => entry.key !== "hide");
  useMenuIconsRead(opens.map((entry) => entry.key));
  const hide = shortcuts.find((entry) => entry.key === "hide");
  const HideIcon = hide?.icon;
  const label = agents ? `${S.dock.launcher} · ${S.dock.launcherPending}` : S.dock.launcher;

  return (
    <div
      ref={wrapRef}
      inert={leaving || undefined}
      data-testid="dock-launcher"
      data-fan={open ? "open" : "closed"}
      data-crowded={crowded ? "" : undefined}
      style={leaving ? areaSize.current : undefined}
      className="style-penguin pointer-events-none absolute inset-0 z-window-overlay bg-transparent"
    >
      <FloatingBall value={ball} onValueChange={onBallChange} showLabel={S.dock.launcherShow}>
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
                      onClick={({ detail }) => {
                        setByKey(detail === 0);
                        setOpen((was) => !was);
                      }}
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
              {agents && (
                <CornerMark>
                  <StatusIcon status="pending" />
                </CornerMark>
              )}
            </TooltipTrigger>
            <TooltipContent side={ball.side === "right" ? "left" : "right"}>{label}</TooltipContent>
          </Tooltip>
          <DropdownMenuContent
            data-testid="dock-launcher-fan"
            fromKey={byKey}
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
                // While a subagent waits, its row goes to the question.
                onClick={entry.key === "agents" && agents ? agents.onShow : entry.choose}
              >
                <ToolIcon id={entry.key} icon={entry.icon} />
                {entry.label}
                {entry.key === "agents" && agents && (
                  <StatusIcon status="pending" aria-label={S.dock.launcherPending} />
                )}
                {entry.shortcut !== undefined && <ShortcutKeys id={entry.shortcut} />}
              </DropdownMenuItem>
            ))}
            {hide !== undefined && HideIcon !== undefined && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem data-testid="dock-launcher-hide" onClick={hide.choose}>
                  {/* A command, not a tool: a line glyph, in the middle of the tools' icon column. */}
                  <span aria-hidden className="flex size-4.5 items-center justify-center">
                    <HideIcon />
                  </span>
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

/** What the last ball measured, for the next one to start from: it does not tuck in as it comes. */
let lastCrowded = false;

/** The side the reader left the ball on, and whether they tucked it away: the next page's too. */
let chosen: Pick<FloatingBallValue, "side" | "tucked"> = { side: "right", tucked: false };

/**
 * Whether the margin between the transcript's column and the pane's edge is under
 * launcherColumnClearance. Measured again as the chat body changes its size; a column that mounts
 * after the launcher is picked up as it appears.
 */
function useColumnCrowding(
  wrapRef: RefObject<HTMLDivElement | null>,
  side: "left" | "right",
): boolean {
  const [crowded, setCrowded] = useState(() => lastCrowded);
  useLayoutEffect(() => {
    const host = wrapRef.current?.parentElement;
    if (!host || typeof ResizeObserver === "undefined") return;
    const column = () => host.querySelector<HTMLElement>('[data-slot="message-scroller-content"]');
    const measure = () => {
      const content = column();
      if (!content) {
        setCrowded(false);
        return;
      }
      const box = host.getBoundingClientRect();
      const col = content.getBoundingClientRect();
      const free = side === "right" ? box.right - col.right : col.left - box.left;
      const rootPx = parseFloat(getComputedStyle(document.documentElement).fontSize);
      lastCrowded = free < launcherColumnClearance(rootPx);
      setCrowded(lastCrowded);
    };
    // Its first report comes once the page is laid out and before it is painted, and what it says
    // is drawn in that paint: the last page's measure does not hold beside another page's docks.
    const resize = new ResizeObserver(() => flushSync(measure));
    resize.observe(host);
    // Until the column exists, watch for it; once it does, its own resizes are the host's.
    let appear: MutationObserver | null = null;
    if (!column()) {
      appear = new MutationObserver(() => {
        if (!column()) return;
        appear?.disconnect();
        appear = null;
        requestAnimationFrame(measure);
      });
      appear.observe(host, { childList: true, subtree: true });
    }
    return () => {
      resize.disconnect();
      appear?.disconnect();
    };
  }, [wrapRef, side]);
  return crowded;
}
