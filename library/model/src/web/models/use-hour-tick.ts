/** A clock for prices that change on the hour. */
import { useEffect, useState } from "react";
import { type OffPeakDiscount } from "../../model-catalog/index";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/** Earliest UTC instant after `nowMs` when any fixed-offset zone in `offsets` crosses an hour. */
function nextScheduleHourMs(offsets: readonly number[], nowMs: number): number {
  return Math.min(
    ...offsets.map(
      (m) => (Math.floor((nowMs + m * MINUTE_MS) / HOUR_MS) + 1) * HOUR_MS - m * MINUTE_MS,
    ),
  );
}

/**
 * Now, anew at each hour of the active off-peak schedules and when the tab is looked at again:
 * prices, badges and sorts share one instant. Without a schedule it does nothing.
 */
export function useHourTick(scheduleOffsetsKey: string): number {
  const [at, setAt] = useState(() => Date.now());
  useEffect(() => {
    if (!scheduleOffsetsKey) return;
    const offsets = scheduleOffsetsKey.split(",").map(Number);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = (): void => {
      clearTimeout(timer);
      const nowMs = Date.now();
      const next = nextScheduleHourMs(offsets, nowMs);
      setAt((prev) => (nextScheduleHourMs(offsets, prev) === next ? prev : nowMs));
      timer = setTimeout(arm, Math.max(1, next - nowMs));
    };
    const onReturn = (): void => {
      if (document.visibilityState === "visible") arm();
    };
    arm();
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
    };
  }, [scheduleOffsetsKey]);
  return at;
}
