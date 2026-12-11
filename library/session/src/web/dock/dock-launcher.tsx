/**
 * The floating launcher for the workbench — an AssistiveTouch-style ball floating clear of
 * the chat body's right edge while no dock surface is up, so the dock's panels stay
 * discoverable for a user who never notices the toolbar's toggle. The ball carries a short
 * caption, and a click fans out one round button per panel the registry offers here (the
 * terminal among them) onto a tight ring centred on it and opening leftward. The entries are
 * glyphs alone; the caption
 * under the ball is where their names are read — it shows the hovered or focused entry's
 * name — because seven name pills floating around the ball is what pushed the ring far
 * enough out to stop reading as one object. The ball is that readout's other half: it draws
 * the pointed-at entry's glyph, an expand mark while the pointer or focus is on the ball
 * itself, and the workbench tiles the rest of the time. Nothing carries a tooltip: every name
 * is already on screen. Picking an entry opens its panel: in the right dock on a wide window,
 * in the merged bottom surface on a narrow one, which makes that surface visible and unmounts
 * the launcher. The arc's last entry puts the launcher away for good, remembered as a global
 * preference and turned back on from Appearance settings. The ball drags along the edge —
 * another global preference, a ratio of the body's height — and springs back onto it when
 * let go; Esc, a press elsewhere or a scroll folds the fan.
 *
 * Mounted inside the chat body, the region between the toolbar and the composer: clamping
 * to its own container is what keeps it off both, and its right edge is the chat column's
 * (the dock row's, while the dock is hidden). The position is written to the node directly
 * — a transform driven by two spring drivers — rather than through React state, because a
 * drag moves it every frame. The decisions live in dock-launcher-state.ts; the ball and the
 * fan are drawn below on the kit's tokens (the kit's `FloatingBall` tucks to an edge and has no
 * fan or caption: a P4 kit gap), and this container holds their motion, their gestures and what
 * each entry opens.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";
import { LayoutGridIcon, Maximize2Icon, Minimize2Icon } from "lucide-react";
import { cn } from "@prismshadow/penguin-kit";

import {
  SPRING_DEFAULT,
  SPRING_MOMENTUM,
  createSpringDriver,
  scrollMovesAnchor,
  usePointerDrag,
  usePrefersReducedMotion,
  type SpringDriver,
} from "./gesture";
import { useSessionPanelOpener } from "./session-panel-opener";
import { S } from "@prismshadow/penguin-web/internal";

import { useSessionShortcuts } from "./session-shortcuts";
import { useDockPanels } from "./panel-registry";
import { dockVersion, isDockVisible, isNarrow, subscribeDock } from "./dock-state";
import {
  FAN_ENTRY_SIZE,
  LAUNCHER_BODY_MIN_HEIGHT,
  LAUNCHER_CAPTION_HEIGHT,
  LAUNCHER_SIZE,
  clampLauncherTop,
  dragPosition,
  fanLayout,
  launcherHiddenVersion,
  launcherRatioFromTop,
  launcherTopFromRatio,
  readLauncherHidden,
  readLauncherRatio,
  shouldShowLauncher,
  subscribeLauncherHidden,
  writeLauncherRatio,
} from "./dock-launcher-state";

/**
 * The ball's inset from the body's right edge (px): the ball floats well clear of the edge
 * rather than sitting against it, and that room is what keeps the caption centred. A caption
 * centred under the ball may be up to LAUNCHER_SIZE + 2·EDGE_INSET − 12 ≈ 108px wide before
 * it touches the body's edge — wider than the longest name it shows ("Hide launcher"), so
 * nothing has to slide sideways to stay inside.
 */
const EDGE_INSET = 32;
/** Movement that turns a press into a drag (px); under it the press is a click. */
const DRAG_THRESHOLD = 4;
/** The fan's exit animation, after which its entries unmount (the entries' `animate-out`). */
const FAN_EXIT_MS = 150;
/** Each fan entry leaves the ball this much after the one before it. */
const FAN_STAGGER_MS = 16;
/** Room between the ball and the caption pill under it (px). */
const CAPTION_GAP = 4;

export interface DockLauncherProps {
  /** A pending approval inside a subagent: the amber dot rides the ball and the agents entry. */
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

interface LauncherSpace {
  bodyHeight: number;
  bodyWidth: number;
  listHeight: number;
}

interface FanState extends LauncherSpace {
  /** "closing" keeps the entries mounted through their exit animation. */
  phase: "open" | "closing";
  top: number;
}

interface FanEntry {
  key: string;
  label: string;
  /** Drawn in the fan, and in the ball (one rung larger) while this entry is pointed at. */
  icon: ReactNode;
  badge: boolean;
  testId: string;
  choose: () => void;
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
  // own window): one fan entry each.
  const panels = useDockPanels();
  const shortcuts = useSessionShortcuts(panels, narrow ? undefined : "right", {
    hideEntry: true,
  });
  const reducedMotion = usePrefersReducedMotion();
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;

  const rootRef = useRef<HTMLDivElement | null>(null);
  const ballRef = useRef<HTMLButtonElement | null>(null);
  const fanRef = useRef<HTMLDivElement | null>(null);
  /** The resting position — the stored preference — as a ratio of the body's height. */
  const ratioRef = useRef(readLauncherRatio());
  const space = useRef<LauncherSpace>({ bodyHeight: 0, bodyWidth: 0, listHeight: 0 });
  const draggingRef = useRef(false);
  const [dragging, setDragging] = useState(false);
  /** Set by a completed drag so the click the browser fires on release does not toggle the fan. */
  const suppressClick = useRef(false);

  // ---------------------------------------------------------------------------- position
  // Two spring drivers write the wrapper's transform directly: x is the pull off the edge
  // (0 at rest, negative into the conversation), y the top offset within the body.
  const drivers = useRef<{ x: SpringDriver; y: SpringDriver } | null>(null);
  if (drivers.current === null) {
    const apply = () => {
      const root = rootRef.current;
      const d = drivers.current;
      if (root && d) root.style.transform = `translate(${d.x.value}px, ${d.y.value}px)`;
    };
    drivers.current = { x: createSpringDriver(0, apply), y: createSpringDriver(0, apply) };
  }
  useEffect(
    () => () => {
      drivers.current?.x.dispose();
      drivers.current?.y.dispose();
    },
    [],
  );

  // --------------------------------------------------------------------------------- fan
  const [fan, setFanState] = useState<FanState | null>(null);
  /**
   * The entry the pointer or focus is on: the caption under the ball reads out its name and the
   * ball draws its glyph. The key rather than the label, because the ball redraws the same mark
   * one rung larger than the fan does. Null is nothing pointed at.
   */
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  /** The pointer or focus is on the ball itself: it offers to open rather than naming itself. */
  const [ballActive, setBallActive] = useState(false);
  // Mirrored in a ref so event handlers that fire before the next render read the latest.
  const fanNow = useRef<FanState | null>(null);
  const exitTimer = useRef(0);
  const setFan = useCallback((next: FanState | null) => {
    fanNow.current = next;
    setFanState(next);
  }, []);
  useEffect(() => () => window.clearTimeout(exitTimer.current), []);

  const openFan = useCallback(() => {
    window.clearTimeout(exitTimer.current);
    setFan({
      phase: "open",
      top: drivers.current?.y.value ?? 0,
      ...space.current,
    });
  }, [setFan]);

  /** Folds the fan; `refocus` returns focus to the ball (Esc) so a keyboard user is not stranded. */
  const closeFan = useCallback(
    (refocus: boolean) => {
      setHoveredKey(null);
      const current = fanNow.current;
      if (current !== null && current.phase === "open") {
        if (reducedMotionRef.current) {
          setFan(null);
        } else {
          setFan({ ...current, phase: "closing" });
          window.clearTimeout(exitTimer.current);
          exitTimer.current = window.setTimeout(() => setFan(null), FAN_EXIT_MS);
        }
      }
      if (refocus) ballRef.current?.focus();
    },
    [setFan],
  );

  const fanOpen = fan?.phase === "open";

  // Dismissal while open: a press elsewhere; Esc (capture, stopped — a dialog underneath
  // must not close with it); the user scrolling anywhere (wheel / touch, which a stream
  // auto-following a reply never fires); a scroll that moved the launcher itself.
  useEffect(() => {
    if (!fanOpen) return;
    const root = rootRef.current;
    const inside = (target: EventTarget | null): boolean =>
      target instanceof Node && root?.contains(target) === true;
    const onPointerDown = (event: MouseEvent) => {
      if (!inside(event.target)) closeFan(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      closeFan(true);
    };
    const onUserScroll = (event: Event) => {
      if (!inside(event.target)) closeFan(false);
    };
    const onScroll = (event: Event) => {
      if (scrollMovesAnchor(event.target as Node | null, root)) closeFan(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("wheel", onUserScroll, { capture: true, passive: true });
    window.addEventListener("touchmove", onUserScroll, { capture: true, passive: true });
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("wheel", onUserScroll, { capture: true });
      window.removeEventListener("touchmove", onUserScroll, { capture: true });
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [fanOpen, closeFan]);

  // A composer notice, rotation or soft keyboard can change the available space between
  // opening the shortcuts and choosing one. Keep the ball and its entries in the visible
  // part of the body, including on browsers where the keyboard only shrinks visualViewport.
  useLayoutEffect(() => {
    const root = rootRef.current;
    const body = root?.parentElement;
    const d = drivers.current;
    if (!root || !body || !d) return;
    // The transcript and composer share this Session column in both chat layouts.
    const column = body.parentElement;
    const viewport = window.visualViewport;
    const place = () => {
      const bounds = body.getBoundingClientRect();
      const viewportBottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight;
      const top = Math.max(0, (viewport?.offsetTop ?? 0) - bounds.top);
      const right = viewport ? Math.max(0, bounds.right - viewport.offsetLeft - viewport.width) : 0;
      const bottom = Math.max(0, bounds.bottom - viewportBottom);
      const left = Math.max(0, (viewport?.offsetLeft ?? 0) - bounds.left);
      const height = Math.max(0, body.clientHeight - top - bottom);
      const width = Math.max(0, body.clientWidth - left - right);
      root.style.top = `${top}px`;
      root.style.right = `${EDGE_INSET + right}px`;
      // When the transcript cannot even hold the ball and caption, allow the open list
      // to cover the composer down to the visible bottom of this Session column.
      const listHeight =
        height < LAUNCHER_BODY_MIN_HEIGHT && column
          ? Math.max(
              height,
              Math.min(column.getBoundingClientRect().bottom, viewportBottom) - bounds.top - top,
            )
          : height;
      const previous = space.current;
      if (
        height === previous.bodyHeight &&
        width === previous.bodyWidth &&
        listHeight === previous.listHeight
      )
        return;
      if (height !== previous.bodyHeight && !draggingRef.current) {
        d.y.set(launcherTopFromRatio(ratioRef.current, height));
      }
      space.current = { bodyHeight: height, bodyWidth: width, listHeight };
      if (fanNow.current?.phase === "open") {
        setFan({ ...space.current, phase: "open", top: d.y.value });
      }
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(body);
    if (column) observer.observe(column);
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    return () => {
      observer.disconnect();
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
    };
  }, [setFan]);

  // -------------------------------------------------------------------------------- drag

  /**
   * Lets go of the ball: back onto the edge and inside the body. A completed drag stores
   * where it landed; an abandoned gesture (pointercancel) returns to the stored spot.
   */
  const settle = useCallback((persist: boolean) => {
    draggingRef.current = false;
    setDragging(false);
    const d = drivers.current;
    if (!d) return;
    const bodyHeight = space.current.bodyHeight;
    let top: number;
    if (persist) {
      top = clampLauncherTop(d.y.value, bodyHeight);
      ratioRef.current = launcherRatioFromTop(top, bodyHeight);
      writeLauncherRatio(ratioRef.current);
    } else {
      top = launcherTopFromRatio(ratioRef.current, bodyHeight);
    }
    if (reducedMotionRef.current) {
      d.y.set(top);
      d.x.set(0);
      return;
    }
    d.y.animateTo(top, SPRING_DEFAULT);
    d.x.animateTo(0, SPRING_MOMENTUM);
  }, []);

  const dragProps = usePointerDrag<{ startTop: number; clientX: number; clientY: number }>({
    threshold: DRAG_THRESHOLD,
    begin: (event) => {
      const d = drivers.current;
      if (!d) return null;
      // Gesture takeover: an in-flight snap-back stops where it is and the press continues from there.
      const [top] = d.y.stop();
      d.x.stop();
      return { startTop: top, clientX: event.clientX, clientY: event.clientY };
    },
    onMove: (event, payload) => {
      const d = drivers.current;
      if (!d) return;
      if (!draggingRef.current) {
        draggingRef.current = true;
        setDragging(true);
        closeFan(false);
      }
      const { x, top } = dragPosition(
        payload.startTop,
        event.clientX - payload.clientX,
        event.clientY - payload.clientY,
        space.current.bodyHeight,
      );
      d.x.set(x);
      d.y.set(top);
    },
    onEnd: (_payload, dragged) => {
      if (!dragged) {
        // A press without movement: the click handler toggles the fan; a snap-back the
        // press interrupted resumes.
        settle(false);
        return;
      }
      suppressClick.current = true;
      settle(true);
    },
    onCancel: () => settle(false),
  });

  const onBallClick = () => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    if (fanNow.current?.phase === "open") closeFan(false);
    else openFan();
  };

  // ---------------------------------------------------------------------------- keyboard

  // Arrow keys walk the arc from top to bottom — the entries are in that order in the DOM —
  // with the ball at the head of the sequence and wrap-around; Home/End jump to its ends.
  const onRootKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const current = fanNow.current;
    if (current?.phase !== "open") return;
    if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
    const ball = ballRef.current;
    const entries = [...(fanRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    if (!ball || entries.length === 0) return;
    const column = [ball, ...entries];
    const index = column.indexOf(document.activeElement as HTMLButtonElement);
    let next: number;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = column.length - 1;
    else if (index === -1) next = event.key === "ArrowDown" ? 0 : column.length - 1;
    else next = (index + (event.key === "ArrowDown" ? 1 : -1) + column.length) % column.length;
    event.preventDefault();
    column[next]?.focus();
  };

  // Tabbing out of the launcher folds the fan. Only a move to another element counts: a
  // null relatedTarget is the window losing focus, or a browser that does not focus
  // buttons on click — folding there would unmount an entry under its own click.
  const onRootBlur = (event: ReactFocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget;
    if (next instanceof Node && !rootRef.current?.contains(next)) closeFan(false);
  };

  // ------------------------------------------------------------------------------ render

  const entries: FanEntry[] = shortcuts.map((entry) => ({
    key: entry.key,
    label: entry.label,
    icon:
      entry.key === "hide" ? (
        <span className="flex text-muted-foreground">{entry.icon}</span>
      ) : (
        entry.icon
      ),
    badge: entry.key === "agents" && agentsPending,
    testId: entry.key === "hide" ? "dock-launcher-hide" : `dock-launcher-open-${entry.key}`,
    choose: () => {
      closeFan(false);
      entry.choose();
    },
  }));

  // Where each entry sits on the arc in the space available now. The count is
  // the one being rendered, so a terminal appearing or leaving mid-fan re-spreads the arc.
  const slots = fan === null ? [] : fanLayout(fan.top, fan.bodyHeight, entries.length);
  const listWidth = fan ? fan.bodyWidth - EDGE_INSET - LAUNCHER_SIZE - 16 : 0;
  const needsList = slots.some(({ x, y }, i) => {
    const prior = slots[i - 1];
    return (
      -x + FAN_ENTRY_SIZE / 2 > listWidth + LAUNCHER_SIZE / 2 ||
      (prior && Math.hypot(x - prior.x, y - prior.y) < FAN_ENTRY_SIZE)
    );
  });

  // What the ball shows, in the one place the states cannot contradict each other: an entry being
  // pointed at wins, then the ball's own hover — which names what the NEXT CLICK does, not what
  // the ball is, so an open fan offers to close and a closed one offers to open — and the resting
  // workbench mark last. A fan merely standing open is not a hover.
  // List rows already show their names beside the glyph.
  const hovered = needsList ? null : entries.find((entry) => entry.key === hoveredKey);
  const ballAction = fanOpen ? S.dock.launcherClose : S.dock.launcherOpen;
  const captionText = hovered?.label ?? (ballActive ? ballAction : S.dock.launcherCaption);
  const ballGlyph = hovered ? (
    hovered.icon
  ) : ballActive ? (
    fanOpen ? (
      <Minimize2Icon aria-hidden />
    ) : (
      <Maximize2Icon aria-hidden />
    )
  ) : (
    <LayoutGridIcon aria-hidden />
  );

  const label = agentsPending ? `${S.dock.launcher} · ${S.dock.launcherPending}` : S.dock.launcher;
  useLayoutEffect(() => {
    const list = fanRef.current;
    const focused = list?.querySelector<HTMLElement>(":focus");
    if (!needsList || !list || !focused) return;
    focused.scrollIntoView({ block: "nearest" });
    const box = list.getBoundingClientRect();
    const item = focused.getBoundingClientRect();
    if (item.bottom > box.bottom - 4) list.scrollTop += Math.ceil(item.bottom - (box.bottom - 4));
    else if (item.top < box.top + 4) list.scrollTop -= Math.ceil(box.top + 4 - item.top);
  }, [needsList, fan?.listHeight, fan?.bodyWidth]);

  return (
    <div
      ref={rootRef}
      data-testid="dock-launcher"
      data-fan={fan?.phase ?? "closed"}
      onKeyDown={onRootKeyDown}
      onBlur={onRootBlur}
      className="absolute top-0 z-30"
      style={{ right: EDGE_INSET, width: LAUNCHER_SIZE, height: LAUNCHER_SIZE }}
    >
      {fan !== null && (
        <LauncherFan
          listBounds={
            needsList
              ? {
                  top: 4 - fan.top,
                  width: Math.max(0, Math.min(220, listWidth)),
                  maxHeight: Math.max(0, fan.listHeight - 8),
                }
              : undefined
          }
          fanRef={fanRef}
          label={S.dock.launcherPanels}
          phase={fan.phase}
          entrySize={FAN_ENTRY_SIZE}
          // One slot per entry by construction; the guard is only the index type's.
          entries={entries.flatMap((entry, index) => {
            const slot = slots[index];
            return slot === undefined
              ? []
              : [
                  {
                    key: entry.key,
                    // The glyph carries no text, so the name lives in the accessible name and
                    // in the caption under the ball, which reads out whatever is pointed at.
                    label: entry.label,
                    glyph: entry.icon,
                    badge: entry.badge,
                    testId: entry.testId,
                    x: slot.x,
                    y: slot.y,
                    onChoose: entry.choose,
                  },
                ];
          })}
          onPoint={setHoveredKey}
          onLeave={(left) => setHoveredKey((key) => (key === left ? null : key))}
        />
      )}
      <LauncherBall
        buttonRef={ballRef}
        {...dragProps}
        onClick={onBallClick}
        onMouseEnter={() => setBallActive(true)}
        onMouseLeave={() => setBallActive(false)}
        onFocus={() => setBallActive(true)}
        onBlur={() => setBallActive(false)}
        // No tooltip: the caption under the ball already says what it opens, and the drag is
        // discovered by dragging.
        label={label}
        aria-expanded={fanOpen}
        size={LAUNCHER_SIZE}
        // Spelled from the constant the vertical clamp reserves, so the two cannot drift apart.
        captionHeight={LAUNCHER_CAPTION_HEIGHT}
        glyph={ballGlyph}
        // The launcher's own word at rest, "open" while the ball itself is pointed at, and the
        // pointed-at entry's name while the fan is open — the ball drawing that entry's mark
        // meanwhile.
        caption={captionText}
        lit={fanOpen || dragging}
        dragging={dragging}
        badge={agentsPending}
      />
    </div>
  );
}

// ----------------------------------------------------------------------------------- drawing

/** The launcher's glass: the page's own fill, a little see-through, with the kit's border. */
const GLASS = "border border-border/80 shadow-sm";
const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** The attention dot, cut out of what it sits on by a ring of the page's fill. */
function AttentionDot({ className }: { className: string }) {
  return (
    <span
      aria-hidden
      className={cn("absolute flex rounded-full bg-warning ring-2 ring-background", className)}
    />
  );
}

/**
 * The ball: a round glass button with its glyph, the caption pill hung under it (its height the
 * caller's reserved room, so the two cannot drift apart), and the attention dot on its rim.
 */
function LauncherBall({
  size,
  captionHeight,
  glyph,
  caption,
  label,
  lit,
  dragging,
  badge,
  buttonRef,
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "aria-label"> & {
  size: number;
  captionHeight: number;
  glyph: ReactNode;
  caption: string;
  label: string;
  lit: boolean;
  dragging: boolean;
  badge: boolean;
  buttonRef: Ref<HTMLButtonElement>;
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      {...rest}
      aria-label={label}
      data-testid="dock-launcher-ball"
      style={{ width: size, height: size }}
      // The glyph is swapped the moment the press focuses the ball; a press that landed on the
      // old glyph's node would then lose its click, so the glyph takes no pointer.
      className={cn(
        GLASS,
        FOCUS_RING,
        "relative flex touch-none items-center justify-center rounded-full text-muted-foreground transition-[background-color,color,opacity,box-shadow] duration-150 select-none hover:bg-background/95 hover:text-foreground hover:opacity-100 hover:shadow-lg focus-visible:opacity-100 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-95 [&_svg]:pointer-events-none [&_svg]:size-[22px]",
        lit ? "bg-background/95 text-foreground opacity-100" : "bg-background/75 opacity-80",
        dragging ? "cursor-grabbing" : "cursor-default",
      )}
    >
      {glyph}
      <span
        aria-hidden
        className={cn(
          GLASS,
          "pointer-events-none absolute left-1/2 -translate-x-1/2 rounded-md bg-background/85 px-2 py-0.5 text-xs leading-5 font-medium whitespace-nowrap transition-colors duration-150",
        )}
        style={{ top: size + CAPTION_GAP, height: captionHeight - CAPTION_GAP }}
      >
        {caption}
      </span>
      {badge && <AttentionDot className="top-0.5 right-0.5 size-2" />}
    </button>
  );
}

interface LauncherFanEntry {
  key: string;
  label: string;
  glyph: ReactNode;
  badge: boolean;
  testId: string;
  /** The entry's offset from the ball's centre on the arc (px). */
  x: number;
  y: number;
  onChoose: () => void;
}

/**
 * The fan: round glass buttons standing on the arc around the ball, each flying out of the ball's
 * centre a little after the one before and folding back into it; or, where the arc does not fit
 * (`listBounds`), the same entries as a menu's rows with their names beside the glyphs.
 */
function LauncherFan({
  entries,
  phase,
  entrySize,
  listBounds,
  label,
  onPoint,
  onLeave,
  fanRef,
}: {
  entries: readonly LauncherFanEntry[];
  phase: "open" | "closing";
  entrySize: number;
  listBounds: { top: number; width: number; maxHeight: number } | undefined;
  label: string;
  onPoint: (key: string) => void;
  onLeave: (key: string) => void;
  fanRef: Ref<HTMLDivElement>;
}) {
  const list = listBounds !== undefined;
  return (
    <div
      ref={fanRef}
      role="group"
      aria-label={label}
      data-testid="dock-launcher-fan"
      className={
        list
          ? "absolute right-full mr-2 overflow-y-auto overscroll-contain rounded-md border bg-popover p-1 text-popover-foreground shadow-lg"
          : "absolute top-1/2 left-1/2 size-0"
      }
      style={listBounds}
    >
      {entries.map((entry, index) => (
        <button
          key={entry.key}
          type="button"
          data-testid={entry.testId}
          aria-label={entry.label}
          onClick={entry.onChoose}
          onMouseEnter={() => onPoint(entry.key)}
          onMouseLeave={() => onLeave(entry.key)}
          onFocus={() => onPoint(entry.key)}
          onBlur={() => onLeave(entry.key)}
          className={
            list
              ? "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-start text-sm outline-none hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground [&_svg]:size-4"
              : cn(
                  GLASS,
                  FOCUS_RING,
                  "absolute flex items-center justify-center rounded-full bg-background/90 text-muted-foreground transition-colors duration-150 hover:bg-background hover:text-foreground motion-reduce:animate-none [&_svg]:size-[19px]",
                  phase === "closing"
                    ? "animate-out duration-150 ease-in fade-out-0 zoom-out-50"
                    : "animate-in duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] fade-in-0 zoom-in-50",
                )
          }
          style={
            list
              ? undefined
              : ({
                  width: entrySize,
                  height: entrySize,
                  left: -entrySize / 2,
                  top: -entrySize / 2,
                  // The resting place on the arc; the entrance starts from the ball's centre.
                  transform: `translate(${entry.x.toFixed(1)}px, ${entry.y.toFixed(1)}px)`,
                  animationDelay: phase === "closing" ? "0ms" : `${index * FAN_STAGGER_MS}ms`,
                  animationFillMode: "both",
                } as CSSProperties)
          }
        >
          {list ? (
            <>
              <span className="flex shrink-0 items-center">{entry.glyph}</span>
              <span className="min-w-0 flex-1 truncate">{entry.label}</span>
            </>
          ) : (
            entry.glyph
          )}
          {!list && entry.badge && <AttentionDot className="-top-0.5 -right-0.5 size-1.5" />}
        </button>
      ))}
    </div>
  );
}
