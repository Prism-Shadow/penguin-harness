/**
 * What the app draws over the built-in browser's page area on screen while an agent's turn holds
 * the tab (browser-layer.tsx places the box over the visible page area each frame, like the agent
 * ring), bottom to top:
 *
 * - The shield (`DrivingShield` below), while the user's input is blocked (their "Let
 *   me use the browser while the Agent drives" is off and they have not taken control): it takes
 *   every click, scroll and drag before it reaches the page under a "not allowed" pointer, and
 *   tells each press to the operation bar (shield-presses.ts), which comes in again, closed or
 *   not, offering "Take control". The agent is not stopped by it — its input is sent to the page
 *   directly, not through this window — and the page cannot see or remove it, since it is not in
 *   the page. It covers the whole page area, the panel's start page and crash card included.
 * - The operation bar (driving-bar.tsx), floating at the top of the page area: above the shield,
 *   so its buttons take presses there.
 * - The agent's cursor (`AgentCursor` below): drawn whenever the agent holds the tab,
 *   whatever the user's setting, from the start of its turn, and only over a page. It rests in
 *   the middle of the page until the agent's first pointer gesture, follows each gesture
 *   (agent-cursor.ts), and is labelled "Agent" with what the agent is doing; it passes over the
 *   bar, never under it.
 *
 * Once the user takes control, only the bar is left ("Hand back to Agent"): the page is theirs.
 * Keys are blocked by the server (`Input.setIgnoreInputEvents` on the page), not here: the page may
 * hold the keyboard focus from before the turn.
 */
import {
  useEffect,
  useRef,
  useSyncExternalStore,
  type PointerEvent,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";

import { cursorAt, cursorLabel, cursorTrack, cursorVersion, subscribeCursor } from "./agent-cursor";
import { showDrivingBar } from "./driving-bar-closed";
import { noteShieldPress } from "./shield-presses";
import { S } from "./strings";

/**
 * Where the page is drawn inside the overlay's box: its offset and scale (geometry.ts `view`), and
 * its own size in CSS px (the cursor's points are in those).
 */
export interface OverlayView {
  left: number;
  top: number;
  scale: number;
  width: number;
  height: number;
}

/** The arrow's size in px. */
const CURSOR_SIZE = 22;
/** Where the arrow's tip sits in its box, px from the box's top-left (the path's 5.5, 3 of 24). */
const CURSOR_TIP = { x: 5, y: 3 } as const;
/** The system pointer's arrow, its tip at the top-left. */
const ARROW =
  "M5.5 3.21V20.8c0 .45.54.67.85.35l4.86-4.86a.5.5 0 0 1 .35-.15h6.87a.5.5 0 0 0 .35-.85L6.35 2.86a.5.5 0 0 0-.85.35Z";

/**
 * The agent's mouse pointer, drawn over a page the app does not own: nothing is put into the
 * page, so the page can neither see nor remove it. It reads as a mouse on any page in any theme:
 * the shape of the system's own arrow, dark with a light edge, and beside it a dark pill saying
 * who is acting ("Agent") and, once known, what it is doing. The page's colours are the site's,
 * not the app's, so its colours are fixed (browser.css) rather than the theme's surfaces. A click
 * opens a ring from the tip.
 */
function AgentCursor({
  ref,
  name,
  action,
}: {
  ref: Ref<HTMLDivElement>;
  name: string;
  action: string | null;
}) {
  return (
    <div
      ref={ref}
      aria-hidden
      data-testid="agent-cursor"
      data-pressed="false"
      data-flip="false"
      className="browser-agent-cursor"
    >
      <span className="browser-agent-cursor-press" />
      {/* ui-allow hand-svg: the agent's pointer over a site's page, in fixed colours for any page */}
      <svg
        className="browser-agent-cursor-arrow"
        width={CURSOR_SIZE}
        height={CURSOR_SIZE}
        viewBox="0 0 24 24"
      >
        <path d={ARROW} />
      </svg>
      <span className="browser-agent-cursor-label">
        <span className="font-semibold">{name}</span>
        {action !== null && action !== "" && <span>{action}</span>}
      </span>
    </div>
  );
}

/**
 * Puts the cursor's tip at (`x`, `y`) in the box it is drawn in (`width` px wide): its position,
 * whether a click's ring shows, and the label on the arrow's left when it would not fit on its
 * right. Written straight to the element, for the frame loop.
 */
function placeAgentCursor(
  el: HTMLElement,
  at: { x: number; y: number; pressed: boolean },
  width: number,
): void {
  const left = at.x - CURSOR_TIP.x;
  const top = at.y - CURSOR_TIP.y;
  el.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  const label = el.querySelector<HTMLElement>(".browser-agent-cursor-label");
  const room = width - left - CURSOR_SIZE;
  el.dataset.flip = label !== null && label.offsetWidth > room ? "true" : "false";
  el.dataset.pressed = at.pressed ? "true" : "false";
}

/**
 * The shield over the page while the user's input is blocked: it takes every press, scroll and
 * context menu before the page gets it, under a "not allowed" pointer, and says nothing itself
 * (the operation bar above it does). A press is told to `onPress`.
 */
function DrivingShield({ onPress }: { onPress: () => void }) {
  const pressed = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    onPress();
  };
  return (
    <div
      data-testid="driving-shield"
      className="absolute inset-0 cursor-not-allowed"
      onPointerDown={pressed}
      onContextMenu={(event) => event.preventDefault()}
    />
  );
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function AgentOverlay({
  boxRef,
  view,
  tabId,
  shield,
  cursor = true,
  bar,
}: {
  /** The box browser-layer.tsx places over the page area on screen. */
  boxRef: Ref<HTMLDivElement>;
  /** The page's placement in that box, as of the last frame. */
  view: RefObject<OverlayView | null>;
  tabId: number;
  /** The user's input is blocked: catch it under a "not allowed" pointer. */
  shield: boolean;
  /** The agent holds the tab: draw its cursor (off once the user took control). */
  cursor?: boolean;
  /** The operation bar, between the shield and the cursor. */
  bar?: ReactNode;
}) {
  useSyncExternalStore(subscribeCursor, cursorVersion, cursorVersion);
  const action = cursorLabel(tabId);
  const actions = S.builtinBrowser.actions as Record<string, string | undefined>;
  const label = action === undefined ? null : (actions[action] ?? action);
  const cursorRef = useRef<HTMLDivElement | null>(null);

  // The cursor follows its gesture every frame; the page's placement can also move under a
  // resting cursor (the dock resizing), so it keeps following.
  const track = cursorTrack(tabId);
  useEffect(() => {
    const cursor = cursorRef.current;
    if (cursor === null) return;
    const reduced = prefersReducedMotion();
    let frame = 0;
    const place = () => {
      const placed = view.current;
      if (placed === null) {
        cursor.style.display = "none";
      } else {
        cursor.style.display = "";
        const at = cursorAt(track, performance.now(), placed, reduced);
        placeAgentCursor(
          cursor,
          {
            x: placed.left + at.x * placed.scale,
            y: placed.top + at.y * placed.scale,
            pressed: at.pressed,
          },
          cursor.parentElement?.clientWidth ?? Infinity,
        );
      }
      frame = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, [track, view, cursor]);

  return (
    <div
      ref={boxRef}
      data-testid="builtin-browser-agent-overlay"
      data-shield={shield ? "on" : "off"}
      style={{ display: "none" }}
      className={`fixed overflow-hidden ${shield ? "pointer-events-auto" : "pointer-events-none"}`}
    >
      {shield && (
        <DrivingShield
          onPress={() => {
            showDrivingBar(tabId);
            noteShieldPress(tabId);
          }}
        />
      )}
      {bar}
      {/* Above the shield and the bar, and never in the pointer's way. */}
      {cursor && <AgentCursor ref={cursorRef} name={S.builtinBrowser.cursorName} action={label} />}
    </div>
  );
}
