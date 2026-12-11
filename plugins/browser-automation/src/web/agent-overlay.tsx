/**
 * What the app draws over the built-in browser's page on screen while an agent's turn holds it
 * (browser-layer.tsx places the box over the page each frame, like the agent ring):
 *
 * - The agent's cursor (the UI package's `AgentCursor`): drawn whenever the agent holds the tab,
 *   whatever the user's setting, from the start of its turn. It rests in the middle of the page
 *   until the agent's first pointer gesture, follows each gesture (agent-cursor.ts), and is
 *   labelled "Agent" with what the agent is doing.
 * - The shield (the UI package's `DrivingShield`), while the user's input is blocked (their "Let
 *   me use the browser while the Agent drives" is off and they have not taken control): it takes
 *   every click, scroll and drag before it reaches the page, and once the pointer is over the page
 *   it says the agent is operating it, with "Take control". The agent is not stopped by it — its
 *   input is sent to the page directly, not through this window — and the page cannot see or
 *   remove it, since it is not in the page.
 *
 * Once the user takes control, the layer does not draw this at all: the page is theirs.
 * Keys are blocked by the server (`Input.setIgnoreInputEvents` on the page), not here: the page may
 * hold the keyboard focus from before the turn.
 */
import { useEffect, useRef, useSyncExternalStore, type Ref, type RefObject } from "react";

import { AgentCursor, DrivingShield, placeAgentCursor } from "@prismshadow/penguin-ui";
import { cursorAt, cursorLabel, cursorTrack, cursorVersion, subscribeCursor } from "./agent-cursor";
import { switchTabControl } from "./browser-actions";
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
}: {
  /** The box browser-layer.tsx places over the page on screen. */
  boxRef: Ref<HTMLDivElement>;
  /** The page's placement in that box, as of the last frame. */
  view: RefObject<OverlayView | null>;
  tabId: number;
  /** The user's input is blocked: catch it, and offer "Take control". */
  shield: boolean;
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
  }, [track, view]);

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
          notice={S.builtinBrowser.agentOperating}
          actionLabel={S.builtinBrowser.takeControl}
          actionHint={S.builtinBrowser.takeControlHint}
          onAction={() => void switchTabControl(tabId, "user")}
        />
      )}
      {/* Above the shield, and never in the pointer's way. */}
      <AgentCursor ref={cursorRef} name={S.builtinBrowser.cursorName} action={label} />
    </div>
  );
}
