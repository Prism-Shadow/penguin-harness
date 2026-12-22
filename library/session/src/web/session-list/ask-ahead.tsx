/**
 * Asks for a conversation before it is opened: once the pointer has rested on its row for a
 * moment, and at the latest when it goes down (ask-ahead-pointer.ts). The visit takes the answer
 * over (openVisitAhead), so what the server needs for it passes while the reader still aims.
 *
 * One conversation at a time. The answer is thrown away when the pointer leaves the row, when the
 * list scrolls under it and when nobody comes for it. A row that only scrolls past is never asked
 * for: resting counts from a movement of the pointer itself, never from the list's. Left alone
 * are the conversation on screen, those still in memory, and those of another machine, where
 * asking would start a transfer over its connection.
 */
import { FIRST_READ, machineForSession, openVisitAhead } from "@prismshadow/penguin-web/internal";
import { useEffect, useRef } from "react";

import { isConversationKept } from "../chat/use-session-stream";
import { createAskAhead } from "./ask-ahead-pointer";

/** The row a pointer event is on, when its conversation is one to ask for. */
function rowOf(event: Event): string | null {
  const row = (event.target as Element | null)?.closest?.<HTMLElement>("[data-session-id]");
  const id = row?.dataset.sessionId;
  if (id === undefined || row!.getAttribute("aria-current") === "page") return null;
  return machineForSession(id) === null && !isConversationKept(id) ? id : null;
}

/** Asks ahead for the rows of the list it is rendered in. Draws nothing. */
export function AskAhead() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const list = ref.current?.parentElement;
    const scroller = list?.closest('[data-slot="sidebar-content"]');
    if (!list || !scroller) return;
    const pointer = createAskAhead((sessionId) => openVisitAhead(sessionId, FIRST_READ));
    const stop = new AbortController();
    const options = { signal: stop.signal, passive: true };
    const on = (
      type: "move" | "down" | "up" | "leave" | "cancel",
      does: (e: PointerEvent) => void,
    ) => list.addEventListener(`pointer${type}`, does, options);
    on("move", (e) => pointer.over(rowOf(e)));
    on("down", (e) => {
      const row = rowOf(e);
      if (e.pointerType === "touch") pointer.over(row);
      else if (row !== null && e.button === 0) pointer.press(row);
    });
    // A finger that goes down may be about to scroll; lifted on the row, it was a tap.
    on("up", (e) => {
      const row = e.pointerType === "touch" ? rowOf(e) : null;
      if (row !== null) pointer.press(row);
    });
    on("leave", pointer.leave);
    on("cancel", pointer.cancel);
    scroller.addEventListener("scroll", pointer.leave, options);
    return () => {
      stop.abort();
      pointer.leave();
    };
  }, []);
  return <span ref={ref} hidden />;
}
