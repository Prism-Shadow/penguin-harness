import type { StartStep } from "@prismshadow/penguin-server/start-progress";
import type { StartWindow } from "./start-window.js";

/** Keep the latest progress without starting a second Chromium renderer on fast launches. */
export function startProgressWindow(
  open: (startedAt: number) => StartWindow,
  delayMs: number | null,
): StartWindow {
  const startedAt = Date.now();
  let window: StartWindow | undefined;
  let latest: StartStep | undefined;
  function get(): StartWindow {
    if (!window) {
      window = open(startedAt);
      if (latest) window.step(latest);
    }
    return window;
  }
  const timer = delayMs === null ? undefined : setTimeout(() => get().show(), delayMs);
  return {
    show() {
      clearTimeout(timer);
      get().show();
    },
    step(step) {
      latest = step;
      window?.step(step);
    },
    fail(failure) {
      clearTimeout(timer);
      return get().fail(failure);
    },
    close() {
      clearTimeout(timer);
      window?.close();
    },
  };
}
