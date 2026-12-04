/**
 * What the film's scenes share on the home page: a replay clock that runs only while its scene is
 * in view, and an app as the App Center draws it, its icon over its name.
 *
 * A scene replays in steps. Off screen it waits on its first step; in view it walks to its last,
 * rests there, and starts over. Reduced motion rests on the last step for good, so the still
 * picture is always the finished one.
 */
import { useEffect, useState } from "react";
import { AppMark, appName, type AppKey } from "./application-diagrams";
import { useVisibleActivity } from "../lib/visible-activity";
import { usePrefersReducedMotion } from "../lib/reduced-motion";
import "./story-scenes.css";

/**
 * A scene's step: 0 … `last`, one per `tickMs` while `running`, then `rest` ticks on the last
 * step before the next replay.
 */
export function useStepClock(
  running: boolean,
  reduced: boolean,
  last: number,
  tickMs: number,
  rest: number,
) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    setCount(0);
    if (!running) return;
    const timer = window.setInterval(() => setCount((n) => n + 1), tickMs);
    return () => window.clearInterval(timer);
  }, [running, tickMs]);
  if (reduced) return last;
  return Math.min(count % (last + 1 + rest), last);
}

/** A scene's visibility, its reader's motion preference and its clock, together. */
export function useStoryScene<T extends Element>(last: number, tickMs: number, rest: number) {
  const { ref, active } = useVisibleActivity<T>();
  const reduced = usePrefersReducedMotion();
  const running = active && !reduced;
  const step = useStepClock(running, reduced, last, tickMs, rest);
  return { ref, running, reduced, step };
}

/** An app as the App Center shows it: its icon, and its name under it. */
export function StoryApp({
  app,
  size = 44,
  className = "",
}: {
  app: AppKey;
  size?: number;
  className?: string;
}) {
  return (
    <span className={`story-app ${className}`}>
      <AppMark app={app} size={size} />
      <span className="story-app-name">{appName(app)}</span>
    </span>
  );
}
