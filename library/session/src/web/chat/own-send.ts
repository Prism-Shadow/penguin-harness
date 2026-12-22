/**
 * Sending takes the reader to their own message. A transcript that was scrolled up stayed where it
 * was when they sent: neither the message nor its answer came into view.
 *
 * The composer's sends go through `ownSend`, which tells the transcript beside it; the transcript
 * (`useOwnSend` in MessageStream) then goes to its end once, by the same glide as the button back
 * to the latest message, and follows the reply from there. The glide starts when the message
 * appears in the transcript, so that it has one place to go to. A message that does not appear at
 * once (steering and queued messages wait for the running turn) is not waited for: the glide
 * starts shortly after the server has taken it.
 *
 * Only a send of this window moves the view: a message from another window, a schedule or a queue
 * that starts by itself leaves a reader of history alone. So does a send that failed, and a reader
 * who scrolls up themselves while the message is on its way.
 */
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import type { ChatItem } from "@prismshadow/penguin-web/internal";

const OWN_SEND_EVENT = "penguin:own-send";
type OwnSendPhase = "sending" | "taken" | "refused";

/** How long a message the server has taken may take to appear before the view goes without it. */
export const LANDING_WAIT_MS = 150;

/** Wraps one of the composer's sends, so that the transcript in `scroller` hears how it goes. */
export function ownSend<A extends unknown[], R>(
  scroller: RefObject<HTMLElement | null>,
  post: (...args: A) => Promise<R>,
): (...args: A) => Promise<R> {
  const tell = (phase: OwnSendPhase) =>
    scroller.current?.dispatchEvent(new CustomEvent(OWN_SEND_EVENT, { detail: phase }));
  return async (...args) => {
    tell("sending");
    let taken = false;
    try {
      const result = await post(...args);
      // A send answers whether it was taken; steering answers "queued" when it was.
      taken = result === true || result === "queued";
      return result;
    } finally {
      tell(taken ? "taken" : "refused");
    }
  };
}

/** The last message a person sent: what changes when a new one appears. */
function lastSentId(items: readonly ChatItem[]): number | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const { kind, id } = items[i]!;
    if (kind === "user_text" || kind === "user_image" || kind === "user_steering") return id;
  }
  return null;
}

/** The transcript's half: calls `toLatest` once for each message sent from the composer beside it. */
export function useOwnSend({
  scrollRef,
  items,
  version,
  toLatest,
}: {
  scrollRef: RefObject<HTMLElement | null>;
  items: readonly ChatItem[];
  /** Changes with every change of `items`, which are changed in place. */
  version: number;
  /** Goes to the end and follows from there; asked for also where the view already follows. */
  toLatest: () => void;
}): void {
  const latest = useRef({ items, toLatest });
  latest.current = { items, toLatest };
  /** A message on its way: the last one that stood in the transcript before it. */
  const awaited = useRef<{ after: number | null } | null>(null);
  const timer = useRef<number | null>(null);
  const frame = useRef<number | null>(null);

  const forget = () => {
    awaited.current = null;
    if (timer.current !== null) window.clearTimeout(timer.current);
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    timer.current = frame.current = null;
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onSend = (e: Event) => {
      const phase = (e as CustomEvent<OwnSendPhase>).detail;
      if (phase === "sending") {
        forget();
        awaited.current = { after: lastSentId(latest.current.items) };
      } else if (phase === "refused") {
        forget();
      } else if (awaited.current !== null) {
        timer.current = window.setTimeout(() => {
          forget();
          latest.current.toLatest();
        }, LANDING_WAIT_MS);
      }
    };
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY < 0) forget();
    };
    el.addEventListener(OWN_SEND_EVENT, onSend);
    el.addEventListener("wheel", onWheel, { passive: true });
    el.addEventListener("touchmove", forget, { passive: true });
    return () => {
      forget();
      el.removeEventListener(OWN_SEND_EVENT, onSend);
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("touchmove", forget);
    };
  }, [scrollRef]);

  useLayoutEffect(() => {
    if (awaited.current === null || lastSentId(items) === awaited.current.after) return;
    forget();
    // From the next frame on: the end is read once the message has been laid out.
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      latest.current.toLatest();
    });
  }, [items, version]);
}
