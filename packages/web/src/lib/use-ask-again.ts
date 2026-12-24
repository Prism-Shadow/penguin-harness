/**
 * What failed is asked for again by itself, for as long as it is on screen as failed: at a growing
 * distance, and at once when the server comes back after it was out of reach. The person need not
 * press Retry for something that works again.
 */
import { useEffect, useRef } from "react";
import { ApiError } from "../api/client";
import { onServerBack } from "./read-until-listed";

/** The waits between the asks, in order; the last one repeats. */
export const ASK_AGAIN_MS: readonly number[] = [5_000, 10_000, 30_000, 60_000];

/** Whether asking again may bring another answer: the server's trouble may, a refusal stays one. */
export function mayPass(cause: unknown): boolean {
  return cause instanceof ApiError && (cause.status === 0 || cause.status >= 500);
}

/** `failed`: what failed, by a key that is the same for every try; null while nothing has. */
export function useAskAgain(failed: string | null, ask: () => void): void {
  const now = useRef(ask);
  now.current = ask;
  useEffect(() => {
    if (failed === null) return;
    let timer: ReturnType<typeof setTimeout>;
    const later = (step: number) => {
      timer = setTimeout(
        () => {
          now.current();
          later(step + 1);
        },
        ASK_AGAIN_MS[Math.min(step, ASK_AGAIN_MS.length - 1)],
      );
    };
    later(0);
    const off = onServerBack(() => now.current());
    return () => {
      clearTimeout(timer);
      off();
    };
  }, [failed]);
}
