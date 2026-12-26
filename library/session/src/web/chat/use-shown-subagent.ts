/**
 * Which subagent the Agents panel shows, and that its question can be read once somebody has asked
 * for it. Only a press changes the choice: a question that arrives while the panel is open marks
 * its subagent and leaves what is being read alone.
 */
import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";

import { useOptionalDockPanel } from "../dock";
import type { WaitingSubagent } from "../lib/waiting-subagents";

export interface SubagentSelection {
  sessionId: string;
  /** Its chain of session ids (ends with its own; empty for the main conversation). */
  origin: string[];
}

/** The jump commands already obeyed: one kept with the conversation comes back on every visit. */
const obeyed = new WeakSet<SubagentSelection>();

/** The question's block in the child's transcript, the last one if several wait. */
function questionIn(scroller: HTMLElement | null): HTMLElement | null {
  const blocks = scroller?.querySelectorAll<HTMLElement>('[data-slot="confirmation"]') ?? [];
  return blocks[blocks.length - 1] ?? null;
}

/**
 * Whether the question can be read at the transcript's end, where the last block stands: from its
 * title down to its buttons, clear of the heads that stay pinned over it.
 */
function fits(scroller: HTMLElement, block: HTMLElement): boolean {
  const title = block.querySelector('[data-slot="confirmation-title"]') ?? block;
  const end = scroller.scrollHeight - scroller.scrollTop + scroller.getBoundingClientRect().top;
  let need = end - title.getBoundingClientRect().top;
  for (
    let around = block.parentElement;
    around !== null && around !== scroller;
    around = around.parentElement
  )
    need += around.querySelector<HTMLElement>(":scope > [data-sticky-head]")?.offsetHeight ?? 0;
  return need <= scroller.clientHeight;
}

/** The panel takes its size well within this time (ms). */
const SETTLES_MS = 1000;

/** Keeps a transcript at its end while the panel around it takes its size, or until a hand moves it. */
function holdAtEnd(scroller: HTMLElement): () => void {
  const toEnd = () => {
    scroller.scrollTop = scroller.scrollHeight;
  };
  const sizes = new ResizeObserver(toEnd);
  const hands = new AbortController();
  const end = () => {
    clearTimeout(settled);
    sizes.disconnect();
    hands.abort();
  };
  const settled = setTimeout(end, SETTLES_MS);
  for (const type of ["wheel", "touchstart", "pointerdown", "keydown"])
    window.addEventListener(type, end, { capture: true, passive: true, signal: hands.signal });
  toEnd();
  sizes.observe(scroller);
  if (scroller.firstElementChild) sizes.observe(scroller.firstElementChild);
  return end;
}

export function useShownSubagent({
  onScreen,
  command,
  waiting,
  onAnchor,
}: {
  /** The panel is on screen: its dock is open and its tab in front. */
  onScreen: boolean;
  /** The conversation's jump command: a press on a subagent's row, or on a sign that one waits. */
  command: SubagentSelection | null;
  /** The subagents that wait for the person, the one that asked first first. */
  waiting: readonly WaitingSubagent[];
  /** Told of the direct child whose turn holds the choice, when a jump made it. */
  onAnchor: (sessionId: string) => void;
}) {
  const [selected, setSelected] = useState<SubagentSelection | null>(null);
  /** The subagent whose question a press asked for, until it is in view. */
  const asked = useRef<string | null>(null);
  /** Was on screen at the last look; a press that names a subagent may come before the panel does. */
  const seen = useRef({ onScreen: false, named: false });

  const select = useCallback((to: SubagentSelection | null) => {
    asked.current = null;
    setSelected(to);
  }, []);
  const jump = useCallback(
    (to: SubagentSelection) => {
      onAnchor(to.origin[0] ?? to.sessionId);
      select({ sessionId: to.sessionId, origin: to.origin });
    },
    [onAnchor, select],
  );
  /** A press on a sign that this subagent waits. */
  const show = useCallback(
    (to: SubagentSelection) => {
      jump(to);
      asked.current = to.sessionId;
    },
    [jump],
  );

  useLayoutEffect(() => {
    const { named } = seen.current;
    const opens = onScreen && !seen.current.onScreen;
    seen.current = { onScreen, named: named && !onScreen };
    if (command !== null && !obeyed.has(command)) {
      obeyed.add(command);
      seen.current.named = !onScreen;
      if (waiting.some((subagent) => subagent.sessionId === command.sessionId)) show(command);
      else jump(command);
      return;
    }
    if (!opens || named) return;
    // Opened with no subagent named: on the one that waits. A panel that is up already as the page
    // loads looks before the open questions have come, and stays: they are marked, one press away.
    const first = waiting[0];
    if (first !== undefined) jump(first);
    else if (command !== null && selected === null) jump(command);
    // The choice is made when the panel opens or a command comes, never because somebody asks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onScreen, command]);

  return { selected, select, show, asked };
}

/**
 * Brings the question a press asked for into view. Once it is drawn, the transcript goes to its end,
 * where it stands, and is held there while the panel takes its size. A bottom panel too low for it
 * covers the conversation (the panel's own full screen, whose button takes it back): only ever after
 * a press, so a question that is gone by then is forgotten.
 */
export function useAskedQuestion({
  asked,
  shown,
  onScreen,
  waiting,
  streamRef,
}: {
  asked: RefObject<string | null>;
  /** The subagent whose transcript is on display. */
  shown: string | null;
  onScreen: boolean;
  waiting: readonly WaitingSubagent[];
  streamRef: RefObject<HTMLElement | null>;
}) {
  const panel = useOptionalDockPanel();
  const holding = useRef<(() => void) | null>(null);
  useLayoutEffect(() => () => holding.current?.(), []);
  useLayoutEffect(() => {
    if (asked.current === null || !onScreen) return;
    if (!waiting.some((subagent) => subagent.sessionId === asked.current)) {
      asked.current = null;
      return;
    }
    const scroller = streamRef.current;
    const block = asked.current === shown ? questionIn(scroller) : null;
    if (scroller === null || block === null) return;
    asked.current = null;
    if (panel?.position === "bottom" && !panel.fullscreen && !fits(scroller, block))
      panel.setFullscreen(true);
    holding.current?.();
    holding.current = holdAtEnd(scroller);
  });
}
