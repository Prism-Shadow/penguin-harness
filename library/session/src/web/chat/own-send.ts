/**
 * Sending takes the reader to their own message: a transcript that was scrolled up goes to its end,
 * as with the button there, and follows the reply. The composer's sends tell the transcript beside
 * it with this event; a message from another window or a schedule tells it nothing.
 */
import type { RefObject } from "react";

export const OWN_SEND_EVENT = "penguin:own-send";

/** Wraps one of the composer's sends, so that the transcript in `scroller` hears of it. */
export function ownSend<A extends unknown[], R>(
  scroller: RefObject<HTMLElement | null>,
  post: (...args: A) => R,
): (...args: A) => R {
  return (...args) => {
    scroller.current?.dispatchEvent(new Event(OWN_SEND_EVENT));
    return post(...args);
  };
}
