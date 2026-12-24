/**
 * Holds a child's wait back until it has lasted a moment. Between two Tasks of one round — a stop
 * hook that sends the child on, a notice it answers at once — its records read as waiting for an
 * instant, and a row that says so would only flicker.
 */
import { useEffect, useState } from "react";

import type { BackgroundChild } from "./background-work";

const HOLD_MS = 1_500;

export function useSettledWaits(children: readonly BackgroundChild[]): BackgroundChild[] {
  const [, redraw] = useState(0);
  const now = Date.now();
  const left = (child: BackgroundChild) =>
    child.state === "queued" && child.idleSinceMs !== undefined
      ? child.idleSinceMs + HOLD_MS - now
      : 0;
  const next = Math.min(...children.map(left).filter((ms) => ms > 0));
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => redraw((n) => n + 1), Math.min(next, HOLD_MS));
    return () => clearTimeout(timer);
  });
  return children.map((child) =>
    left(child) > 0 ? { ...child, state: "running" as const } : child,
  );
}
