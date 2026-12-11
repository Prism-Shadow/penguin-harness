/**
 * The Agent's mouse pointer, drawn by the app over a page it does not own (the built-in browser's
 * `<webview>`): nothing is put into the page, so the page can neither see nor remove it.
 *
 * It reads as a mouse on any page in any theme: the shape of the system's own arrow, dark with a
 * light edge and a soft shadow, and beside it a dark label that says who is acting ("Agent") and,
 * once known, what it is doing. The page's colours are the site's, not the app's, so the colours
 * are fixed (agent-cursor.css) rather than the theme's surfaces. A click opens a ring from the tip.
 *
 * The owner moves it every frame without a render: `placeAgentCursor` writes its position, whether
 * a click's ring shows, and which side of the arrow the label sits on (the left near the right
 * edge of the box it is drawn in, so the label is never cut off).
 */
import type { Ref } from "react";

/** The arrow's size in px. */
export const AGENT_CURSOR_SIZE = 22;
/** Where the arrow's tip sits in its box, px from the box's top-left (the path's 5.5, 3 of 24). */
export const AGENT_CURSOR_TIP = { x: 5, y: 3 } as const;
/** How long a click's ring shows from the moment the click arrives, ms. */
export const AGENT_CURSOR_PRESS_MS = 560;

/** The system pointer's arrow, its tip at the top-left. */
const ARROW =
  "M5.5 3.21V20.8c0 .45.54.67.85.35l4.86-4.86a.5.5 0 0 1 .35-.15h6.87a.5.5 0 0 0 .35-.85L6.35 2.86a.5.5 0 0 0-.85.35Z";

export interface AgentCursorProps {
  /** The element whose position `placeAgentCursor` writes. */
  ref?: Ref<HTMLDivElement>;
  /** Who is acting, always shown: "Agent". */
  name: string;
  /** What it is doing now, after the name; absent before its first action. */
  action?: string | null;
}

export function AgentCursor({ ref, name, action }: AgentCursorProps) {
  return (
    <div
      ref={ref}
      aria-hidden
      data-testid="agent-cursor"
      data-pressed="false"
      data-flip="false"
      className="ui-agent-cursor"
    >
      <span className="ui-agent-cursor-press" />
      <svg
        className="ui-agent-cursor-arrow"
        width={AGENT_CURSOR_SIZE}
        height={AGENT_CURSOR_SIZE}
        viewBox="0 0 24 24"
      >
        <path d={ARROW} />
      </svg>
      <span className="ui-agent-cursor-label">
        <span className="font-semibold">{name}</span>
        {action !== undefined && action !== null && action !== "" && <span>{action}</span>}
      </span>
    </div>
  );
}

/**
 * Puts the cursor's tip at (`x`, `y`) in the box it is drawn in (`width` px wide): its position,
 * whether a click's ring shows (`pressed`), and the label on the arrow's left when it would not
 * fit on its right. Written straight to the element, for a frame loop.
 */
export function placeAgentCursor(
  el: HTMLElement,
  at: { x: number; y: number; pressed: boolean },
  width: number,
): void {
  const left = at.x - AGENT_CURSOR_TIP.x;
  const top = at.y - AGENT_CURSOR_TIP.y;
  el.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  const label = el.querySelector<HTMLElement>(".ui-agent-cursor-label");
  const room = width - left - AGENT_CURSOR_SIZE;
  el.dataset.flip = label !== null && label.offsetWidth > room ? "true" : "false";
  el.dataset.pressed = at.pressed ? "true" : "false";
}
