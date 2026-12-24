/**
 * How one page gives way to another (DESIGN.md §Motion). What leaves is gone in the frame that the
 * arriving page is there, so no frame is empty and none shows two texts:
 *
 * - "conversation": one conversation for another, in one frame and at full strength. One that is
 *   in memory draws its messages, and a panel as it was left, unseen first: some frames for which
 *   the one on screen stands,
 *   so that it is there whole, in its final place. One whose messages have to be fetched is there
 *   at once: its title, its panels and its composer, where the messages then come in. Nothing
 *   fades, and a press on the page meanwhile is the arriving one's.
 * - "page": any other change. The arriving page is visible from its first frame and comes up to
 *   full strength on effects.default.
 * - "sent": New chat becomes the conversation its first message created. As "page", and the
 *   composer stays where it is meanwhile (composer-hold.ts).
 *
 * All of it is written on the elements, not rendered: `data-page-switch` on the page area stands
 * the slots' own fades down (PageSlot), and while `data-page-wait` is there only what was on screen
 * before (`data-stands`) is seen. It describes the change, not the pages, and none of it may render
 * them again.
 */
import { useInsertionEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { useNavigationType } from "react-router";
import {
  pageSessionId,
  sessionAppPair,
  settleOverlays,
  type OpenPage,
} from "@prismshadow/penguin-web/internal";
import {
  DRAFT_SESSION_ID,
  parkedDraftIdOf,
} from "@prismshadow/penguin-library-session/web/chat/draft-sessions";
import { inViewTransition, reducedMotion, timing } from "../motion";
import { holdComposer, isDrawing } from "./composer-hold";

/** The pages of the page area: a slot (an app docked beside a conversation has its own), a route. */
const PAGES = ":is([data-pane], [data-page-route])";

/** The longest a conversation stands in for one in memory (ms), should that never be drawn. */
const STAND_MS = 100;

/** On a panel that has what it shows and draws it in steps, until it is done (draw-in-steps.ts). */
export const UNDRAWN = "data-undrawn";
/** The longest a conversation stands in for such a panel of the next one (ms). */
const PANEL_STAND_MS = 250;

/** The strength an arriving page is first seen at. */
const ENTER_FROM = 0.6;

type Page = Pick<OpenPage, "kind" | "path" | "sessionHost" | "id">;

/**
 * The page a change is told by: a conversation, also while an app docked beside it has the focus.
 * Undefined between the commit that brings a new address and the one that lays it out, both before
 * the paint: the slots still show the page before.
 */
export function pageOnScreen(
  layout: Parameters<typeof sessionAppPair>[0],
  current: OpenPage | null,
): OpenPage | null | undefined {
  if (current && !layout.visible.includes(current.id)) return undefined;
  return (current && sessionAppPair(layout)?.session) ?? current;
}

function isDraft(page: Page): boolean {
  const id = pageSessionId(page as OpenPage);
  return id === DRAFT_SESSION_ID || parkedDraftIdOf(id) !== null;
}

export type PageSwitch = "conversation" | "page" | "sent";

/**
 * How `from` gives way to `to`; null is a page outside the workspace (Agents, Settings). A draft's
 * conversation takes over its history entry (`replace`); opening another from the draft adds one.
 */
export function pageSwitch(from: Page | null, to: Page | null, replaced: boolean): PageSwitch {
  if (from?.kind !== "session" || to?.kind !== "session") return "page";
  return replaced && isDraft(from) && !isDraft(to) ? "sent" : "conversation";
}

/** The pages a person sees in `area`: those that stand, while another is being laid out unseen. */
function onScreen(area: HTMLElement): readonly Element[] {
  const standing = area.querySelectorAll("[data-stands]");
  return [...(standing.length ? standing : area.querySelectorAll(PAGES))];
}

/**
 * Ends everything that still moves in `page`: it is seen settled. What never ends goes on, and what
 * has not begun waits on for its moment (a skeleton that comes only when a read takes long).
 */
function settle(page: Element): void {
  for (const motion of page.getAnimations({ subtree: true })) {
    if (motion.timeline !== document.timeline) continue;
    const { endTime, delay = 0, localTime } = motion.effect?.getComputedTiming() ?? {};
    if (endTime !== Infinity && !(Number(localTime) < delay)) motion.finish();
  }
}

let waiting = false;
const listeners = new Set<() => void>();
function setWaiting(next: boolean): void {
  waiting = next;
  for (const notify of listeners) notify();
}

/**
 * Whether what is on screen stands while the next page gets there: a conversation until the one
 * arriving, laid out unseen, takes its place, and any page between a new address and its layout.
 */
export const pageWaits = () => waiting;
export function subscribePageWaits(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

/**
 * Keeps `standing` on screen until the conversation arriving in `area` has drawn its messages, and
 * the panels that have what they show, then
 * calls `done`. The check runs at the start of a frame, so they are painted in that same frame,
 * scrolled to their place (the transcript's observer sees to that after layout). One that has them
 * drawn already, or has to fetch them, is there in its first frame. A press on the page ends the
 * wait: it is for the page arriving. Returns what ends it now.
 */
function standIn(area: HTMLElement, standing: readonly Element[], done: () => void): () => void {
  for (const page of standing) page.setAttribute("data-stands", "");
  // What is inert has every element styled again, a whole transcript. The page that leaves turns
  // inert with the frame it is gone in, and only gives up the keyboard now.
  const leaving = standing.filter((page) => !page.hasAttribute("data-pane"));
  for (const page of leaving) {
    page.removeAttribute("inert");
    if (page.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  }
  area.dataset.pageWait = "";
  setWaiting(true);
  const since = performance.now();
  let frame = 0;
  const release = () => {
    cancelAnimationFrame(frame);
    area.removeEventListener("pointerdown", show, true);
    delete area.dataset.pageWait;
    for (const page of standing) page.removeAttribute("data-stands");
    for (const page of leaving) {
      const gone = !page.hasAttribute("data-pane");
      page.toggleAttribute("inert", gone);
      // The browser looks for the caret after each frame, and lays out a hidden page to find it.
      const selection = getSelection();
      if (gone && page.contains(selection?.anchorNode ?? null)) selection!.removeAllRanges();
    }
    if (waiting) setWaiting(false);
    settleOverlays();
  };
  function show() {
    for (const page of area.querySelectorAll("[data-pane]")) settle(page);
    release();
    done();
  }
  const check = () => {
    const stood = performance.now() - since;
    const messages = stood < STAND_MS && isDrawing(area);
    const panel = stood < PANEL_STAND_MS && area.querySelector(`[data-pane] [${UNDRAWN}]`) !== null;
    if (!messages && !panel) return show();
    frame = requestAnimationFrame(check);
  };
  frame = requestAnimationFrame(check);
  area.addEventListener("pointerdown", show, true);
  return release;
}

/** Brings the pages in `arriving` up to full strength; returns what ends it now. */
function enter(arriving: readonly Element[]): () => void {
  const t = timing(reducedMotion() ? "effects-fast" : "effects-default");
  if (!t.duration) return () => {};
  const running = arriving.map((page) => page.animate({ opacity: [ENTER_FROM, 1] }, t));
  return () => running.forEach((motion) => motion.cancel());
}

/**
 * Plays the changes of page in `area`. `page` is the one on screen: null at an address outside the
 * workspace, which `path` then tells from the next, undefined while that is not settled.
 */
export function usePageSwitch(
  area: RefObject<HTMLElement | null>,
  page: OpenPage | null | undefined,
  path: string,
): void {
  const replaced = useNavigationType() === "REPLACE";
  const latest = useRef({ page, replaced });
  latest.current = { page, replaced };
  const shown = useRef({ page, id: page?.id ?? path });
  const id = page === undefined ? shown.current.id : (page?.id ?? path);
  const change = useRef<{ kind: PageSwitch; from: string } | null>(null);
  // Read while the change is rendered, the last moment the document still holds what it replaces.
  const before = useRef<readonly Element[]>([]);
  if (shown.current.id !== id) before.current = area.current ? onScreen(area.current) : [];
  // The shell renders with the layout, before `standIn` has begun: it is told at the address.
  const between = page === undefined;
  useLayoutEffect(() => {
    if (!between) return;
    setWaiting(true);
    return () => setWaiting(false);
  }, [between]);
  // Before any layout effect: one inside a page that measures something makes the browser start
  // the slots' transitions there and then, so the mark that stands them down must already be on.
  useInsertionEffect(() => {
    const from = shown.current;
    if (from.id === id) return;
    const { page: to, replaced: byReplace } = latest.current;
    shown.current = { page: to, id };
    const kind = pageSwitch(from.page ?? null, to ?? null, byReplace);
    change.current = { kind, from: from.id };
    if (area.current) area.current.dataset.pageSwitch = kind;
  }, [area, id]);
  useLayoutEffect(() => {
    const el = area.current;
    const made = change.current;
    change.current = null;
    if (!el || !made) return;
    const now = [...el.querySelectorAll(PAGES)];
    const were = before.current.filter((page) => page.isConnected);
    const arriving = now.filter((page) => !were.includes(page));
    before.current = [];
    // The mark goes well after the change is made: with it, the slots' own fades are back.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unmark = () => {
      timer = setTimeout(
        () => delete el.dataset.pageSwitch,
        Number(timing("effects-default").duration) || 0,
      );
    };
    // A conversation that was deleted cannot stand, and one gone back to stands already. A view
    // transition photographs the change, so it is made at once.
    const leaves = were.some((page) => !now.includes(page));
    const waits = made.kind === "conversation" && leaves && arriving.length > 0;
    let stop = () => {};
    if (waits && !inViewTransition()) stop = standIn(el, were, unmark);
    else unmark();
    if (made.kind !== "conversation" && !inViewTransition()) stop = enter(arriving);
    const letGo = made.kind === "sent" ? holdComposer(el, made.from) : undefined;
    return () => {
      clearTimeout(timer);
      stop();
      letGo?.();
    };
  }, [area, id]);
}
