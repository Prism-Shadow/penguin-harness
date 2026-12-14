/**
 * What the app draws over the built-in browser's page on screen while an agent's turn holds it
 * (browser-layer.tsx places the box over the page each frame, like the agent ring):
 *
 * - The agent's cursor and, beside it, what the agent is doing (agent-cursor.ts): drawn whenever
 *   the agent holds the tab, whatever the user's setting.
 * - The shield, while the user's input is blocked (their "Let me use the browser while the Agent
 *   drives" is off and they have not taken control): the box then catches every click, scroll and
 *   drag before it reaches the page, and holds "Take control". The agent is not stopped by it —
 *   its input is sent to the page directly, not through this window — and the page cannot see or
 *   remove it, since it is not in the page.
 *
 * Keys are blocked by the server (`Input.setIgnoreInputEvents` on the page), not here: the page may
 * hold the keyboard focus from before the turn.
 */
import { useEffect, useRef, useSyncExternalStore, type Ref, type RefObject } from "react";

import { Button, GlyphIcon, ICONS, ICON_SIZE } from "@prismshadow/penguin-ui";
import { toneInk } from "@prismshadow/penguin-web-plugin";
import {
  cursorAt,
  cursorLabel,
  cursorTrack,
  cursorVersion,
  subscribeCursor,
  trackLive,
} from "./agent-cursor";
import { switchTabControl } from "./browser-actions";
import { S } from "./strings";

/** The agent's pointer: an arrowhead whose tip is the point, on the icon grid. */
const CURSOR_GLYPH = "M5 3.5 18.5 10.6 12.3 12.3 10.6 18.5Z";
/** Where the glyph's tip sits in its box at the cursor's size (the path's 5,3.5 of 24). */
const TIP = { x: 5 / 24, y: 3.5 / 24 };
const CURSOR_SIZE = 20;

/** Where the page is drawn inside the overlay's box: its offset and scale (geometry.ts `view`). */
export interface OverlayView {
  left: number;
  top: number;
  scale: number;
}

/**
 * The label sits on the web page, whose colours follow the site and not the app's theme, and the
 * themes re-point Tailwind's palette (white and the grays become theme surfaces): a fixed dark
 * pill with white text reads on any page in any theme.
 */
const LABEL_STYLE = { background: "rgba(17, 17, 17, 0.82)", color: "#ffffff" } as const;
/** Pixels between the cursor glyph and its label. */
const LABEL_GAP = 2;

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
  const pressRef = useRef<HTMLSpanElement | null>(null);
  const labelRef = useRef<HTMLSpanElement | null>(null);

  // The cursor follows its gesture every frame while it moves; at rest it is placed once.
  const track = cursorTrack(tabId);
  useEffect(() => {
    const cursor = cursorRef.current;
    if (cursor === null) return;
    let frame = 0;
    const place = () => {
      const now = performance.now();
      const at = track === undefined ? null : cursorAt(track, now);
      const placed = view.current;
      if (at === null || placed === null) {
        cursor.style.display = "none";
      } else {
        cursor.style.display = "";
        const x = placed.left + at.x * placed.scale - CURSOR_SIZE * TIP.x;
        const y = placed.top + at.y * placed.scale - CURSOR_SIZE * TIP.y;
        cursor.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
        // Near the page's right edge the label would be clipped: it moves to the cursor's left.
        const tag = labelRef.current;
        if (tag !== null) {
          const room = (cursor.parentElement?.clientWidth ?? Infinity) - x - CURSOR_SIZE;
          const flip = tag.offsetWidth + LABEL_GAP > room;
          tag.style.left = flip ? "" : `${CURSOR_SIZE + LABEL_GAP}px`;
          tag.style.right = flip ? `${Math.round(CURSOR_SIZE * (1 - TIP.x)) + LABEL_GAP}px` : "";
        }
        if (pressRef.current !== null) pressRef.current.style.opacity = at.pressed ? "1" : "0";
      }
      // The page's placement can move under a resting cursor (the dock resizing): keep following.
      frame = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, [track, view]);

  const moving = track !== undefined && trackLive(track, performance.now());

  return (
    <div
      ref={boxRef}
      data-testid="builtin-browser-agent-overlay"
      data-shield={shield ? "on" : "off"}
      style={{ display: "none" }}
      className={`fixed overflow-hidden ${shield ? "pointer-events-auto cursor-default" : "pointer-events-none"}`}
      // The page under the shield takes nothing from it, the browser's own menu included.
      onContextMenu={shield ? (event) => event.preventDefault() : undefined}
    >
      <div
        ref={cursorRef}
        aria-hidden
        data-testid="builtin-browser-agent-cursor"
        data-moving={moving ? "true" : "false"}
        className="pointer-events-none absolute left-0 top-0 flex items-start"
        style={{ display: "none" }}
      >
        <span className={`relative ${toneInk.busy}`}>
          <span
            ref={pressRef}
            className="browser-agent-press absolute rounded-full border-2 border-current"
            style={{ opacity: 0 }}
          />
          <span className="browser-agent-cursor block">
            <GlyphIcon d={CURSOR_GLYPH} size={CURSOR_SIZE} filled />
          </span>
        </span>
        {label !== null && (
          <span
            ref={labelRef}
            style={{ ...LABEL_STYLE, left: CURSOR_SIZE + LABEL_GAP }}
            className="absolute top-4 whitespace-nowrap rounded-sm px-1.5 py-0.5 text-xs shadow-sm"
          >
            {label}
          </span>
        )}
      </div>
      {shield && (
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2">
          <Button
            size="sm"
            variant="primary"
            title={S.builtinBrowser.takeControlHint}
            leading={<GlyphIcon d={ICONS.hand} size={ICON_SIZE.rowLead} />}
            data-testid="builtin-browser-take-control"
            onClick={() => void switchTabControl(tabId, "user")}
          >
            {S.builtinBrowser.takeControl}
          </Button>
        </div>
      )}
    </div>
  );
}
