/**
 * The first part of a conversation that is shorter than the window.
 *
 * A conversation opens on the newest messages that fit one small read, and the ones before them
 * follow. Where that first part does not fill the window, messages joining above it would push it
 * down under the reader. So for the first second of an opening it stays out of sight, laid out,
 * with the skeleton still in place, until the window is full or nothing more is coming: what is
 * painted first is where it stays. A slower read is not waited for: the part stands at the foot of
 * the window then, and what joins above it moves nothing. So does one on a return, which has no
 * skeleton to keep.
 */
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";

import { createFlag, useFlag, type Flag } from "./flag-store";

/** How long after the page began to load a first part may be kept out of sight. */
const KEPT_BACK_MS = 1_000;

/** Whether older messages are being read, to join above the ones that are here. */
export const olderComing = (older: { hasMore: boolean; loading: boolean; error: string | null }) =>
  older.hasMore && older.loading && older.error === null;

/** One page's opening: when it began to load, and whether what stands in for the messages stays. */
export interface Opening {
  since: number;
  standsIn: Flag;
}

export function createOpening(): Opening {
  return { since: -Infinity, standsIn: createFlag() };
}

/**
 * What stands in the messages' place while they load (`waiting`), and over a first part that is
 * kept back (`filling`: messages are here, and older ones are on their way). It is the same element
 * in both, so the skeleton's pulse runs through.
 */
export function StandIn({
  opening,
  waiting,
  filling,
  children,
}: {
  opening: Opening;
  waiting: boolean;
  filling: boolean;
  children: ReactNode;
}) {
  const stays = useFlag(opening.standsIn);
  useLayoutEffect(() => {
    if (!waiting) return;
    opening.since = performance.now();
    opening.standsIn.set(true);
  }, [opening, waiting]);
  if (!waiting && !(filling && stays)) return null;
  return <div className={waiting ? "min-h-0 flex-1" : "absolute inset-x-0 top-0"}>{children}</div>;
}

/**
 * Keeps a first part back, or stands it at the foot of the window; `coming`: older messages are
 * being read. The function it returns is called after each layout, before the paint.
 */
export function useFirstPart(
  scrollRef: RefObject<HTMLDivElement | null>,
  opening: Opening | undefined,
  coming: boolean,
): () => void {
  const comingRef = useRef(coming);
  comingRef.current = coming;
  const stateRef = useRef<"kept" | "foot" | "placed">("placed");
  const show = useRef((state: "foot" | "placed") => {
    stateRef.current = state;
    const el = scrollRef.current;
    // `safe`: a part that outgrows the window is reachable to its top.
    if (el !== null && state === "foot") el.style.alignContent = "safe end";
    el?.parentElement?.style.removeProperty("visibility");
    opening?.standsIn.set(false);
  }).current;

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el === null || !comingRef.current) return opening?.standsIn.set(false);
    const left = (opening?.since ?? -Infinity) + KEPT_BACK_MS - performance.now();
    if (left <= 0) return show("foot");
    stateRef.current = "kept";
    opening?.standsIn.set(true);
    // The transcript and what floats over it; the round button beside it stays.
    el.parentElement?.style.setProperty("visibility", "hidden");
    const limit = window.setTimeout(() => {
      if (stateRef.current === "kept") show("foot");
    }, left);
    return () => {
      window.clearTimeout(limit);
      show("placed");
    };
  }, [scrollRef, opening, show]);

  // Nothing more is coming: what is here is the conversation, or all that could be read of it.
  useLayoutEffect(() => {
    if (!coming && stateRef.current === "kept") show("placed");
  }, [coming, show]);

  return useRef(() => {
    const el = scrollRef.current;
    if (stateRef.current !== "kept" || el === null) return;
    // From the first message to the end: the room above it, where the next ones join, is not full.
    const content = el.firstElementChild;
    const first = content?.querySelector(":scope > :not([data-history-line])");
    if (!content || !first) return;
    const messages = content.getBoundingClientRect().bottom - first.getBoundingClientRect().top;
    if (messages >= el.clientHeight) show("placed");
  }).current;
}
