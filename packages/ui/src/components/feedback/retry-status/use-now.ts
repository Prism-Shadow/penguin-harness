/**
 * The time now, ticking once a second: one module store for every countdown on the page. One
 * timer, aligned to the second boundary so every subscriber turns over together, stopped while
 * nobody listens and while the document is hidden. Its snapshot is read on each call (the second
 * the render happens in), so a static render shows the instant it renders at and a test pins it
 * with fake timers.
 */
import { useSyncExternalStore } from "react";

const tickers = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;
let watchingVisibility = false;

const hidden = () => typeof document !== "undefined" && document.hidden === true;

/** The current second, in milliseconds. */
const second = () => Math.floor(Date.now() / 1000) * 1000;

function tick() {
  timer = null;
  for (const listener of [...tickers]) listener();
  schedule();
}

/** Arms the timer for the next second boundary, unless nobody listens or nobody can see. */
function schedule() {
  if (timer !== null || tickers.size === 0 || hidden()) return;
  // A few ms past the boundary, so the read on the other side lands in the new second.
  timer = setTimeout(tick, 1000 - (Date.now() % 1000) + 5);
}

function stop() {
  if (timer !== null) clearTimeout(timer);
  timer = null;
}

function onVisibility() {
  if (hidden()) stop();
  else {
    // Back in view: catch up at once, then tick on the boundary again.
    for (const listener of [...tickers]) listener();
    schedule();
  }
}

function subscribeNow(listener: () => void): () => void {
  tickers.add(listener);
  if (!watchingVisibility && typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibility);
    watchingVisibility = true;
  }
  schedule();
  return () => {
    tickers.delete(listener);
    if (tickers.size > 0) return;
    stop();
    if (watchingVisibility) {
      document.removeEventListener("visibilitychange", onVisibility);
      watchingVisibility = false;
    }
  };
}

const still = () => () => {};

/**
 * Milliseconds now, floored to the second; re-renders each second while `enabled`. Disabled, it
 * still answers with the second the component renders in, and stops re-rendering it.
 */
export function useNow(enabled: boolean): number {
  return useSyncExternalStore(enabled ? subscribeNow : still, second, second);
}
