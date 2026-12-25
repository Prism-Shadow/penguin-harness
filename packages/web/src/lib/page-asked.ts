/**
 * The page on screen while another is on its way (page-workspace.tsx). It is drawn as it was until
 * the new one is whole, but it has been left: from the press on it takes no press and no keyboard
 * (page-slot.tsx), so nothing meant for the new conversation is written or sent in the old one: a
 * box that stands in for the new one's holds it until then (type-ahead.ts in library/session).
 *
 * First the router has the new address and React has yet to render it (`ahead`); then the address is
 * there, and its conversation is still being prepared (`asked`).
 */
import { useCallback, useContext, useSyncExternalStore } from "react";
import { holdWords } from "@prismshadow/penguin-library-session/web/chat/type-ahead";
import { kitMenuOpen, watchKitLayers } from "./kit-layers";
import { PageIdentity } from "./page-focus";
import { pageSessionId, type OpenPage, type PageLayout } from "./page-layout";
import { panelHost } from "./session-app-dock";

/** The address the router has gone to, by the conversation it names: null when it names none. */
let ahead: { session: string | null } | null = null;
let asked: PageLayout | null = null;
/**
 * What was asked for is there: nothing is asked for any more. The slots hear of it a moment later
 * (`pagesSettled`), when those out of sight know that they are: told before, the page that was left
 * would be rendered once more in the frame in which the new one comes.
 */
let arrived = false;
/** What is typed on the way was meant for a conversation that was deleted: nobody holds it. */
let afterDelete = false;
const listeners = new Set<() => void>();
const tell = () => {
  for (const listener of listeners) listener();
};

export function askForPages(next: PageLayout | null): void {
  if (next === asked && !arrived) return;
  arrived = false;
  asked = next;
  tell();
}
/** `layout` is on screen. */
export function pagesArrived(layout: PageLayout): void {
  if (layout === asked) arrived = true;
  else askForPages(null);
}
/** The effects of the pages that came have run. */
export function pagesSettled(): void {
  if (arrived) askForPages(null);
}
export const pagesAsked = () => (arrived ? null : asked);

/** `null`: the pages on screen are those of the router's address again. */
export function goAhead(to: { session: string | null } | null, isAfterDelete = false): void {
  afterDelete = isAfterDelete;
  if (to === ahead) return;
  ahead = to;
  tell();
}
export const addressIsAhead = () => ahead !== null;

/** Has what is typed from now on held for the conversation that is on its way, if one is. */
export function holdWhatIsTyped(): void {
  const session = sessionOnItsWay();
  if (!session || afterDelete) return;
  holdWords(session);
  if (!kitMenuOpen()) return;
  // An entry of a menu that leads there closes the menu in the same step, but only after this. The
  // words are held from that moment on: next the menu gives the focus back to its button, where the
  // first letter would be lost.
  const stop = watchKitLayers(() => {
    if (kitMenuOpen()) return;
    stop();
    holdWhatIsTyped();
  });
}

/** The conversation that is on its way to the screen: undefined when nothing is. */
export function sessionOnItsWay(): string | null | undefined {
  if (ahead !== null) return ahead.session;
  const next = pagesAsked();
  if (next === null) return undefined;
  const { pages, visible } = next;
  const coming = pages.find(({ id, kind }) => kind === "session" && visible.includes(id));
  return coming ? pageSessionId(coming) : null;
}

/** Whether something else than the conversation `session` is on its way, though it may be seen. */
export function isSessionLeft(session: string): boolean {
  const coming = sessionOnItsWay();
  return coming !== undefined && coming !== session;
}

function isLeft(page: OpenPage | undefined, next: PageLayout | null): boolean {
  if (page === undefined) return false;
  if (ahead !== null && page.kind === "session") return pageSessionId(page) !== ahead.session;
  return next !== null && !next.visible.includes(page.id);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/**
 * Whether this page has been left for one that is not on screen yet. A page in a panel (`host`: the
 * conversation it stands beside) is left with that conversation. The address names one panel's page
 * at a time: working in that one, or bringing another there, does not leave the page in the other.
 */
export function usePageLeft(
  page: OpenPage | undefined,
  shown: boolean,
  host: string | null,
): boolean {
  return useSyncExternalStore(
    subscribe,
    () =>
      shown &&
      isLeft(page, asked) &&
      (host === null || asked === null || panelHost(asked)?.id !== host),
    () => false,
  );
}

/** The conversation of the page around the caller, New chat's included. */
export function usePageSession(): string | null {
  const page = useContext(PageIdentity);
  return page?.kind === "session" ? pageSessionId(page) : null;
}

/**
 * Whether the page around the caller has been left, asked at the moment it matters: before a
 * message goes out. What React has drawn by then says nothing about it.
 */
export function useIsPageLeft(): () => boolean {
  const page = useContext(PageIdentity);
  return useCallback(() => isLeft(page, pagesAsked()), [page]);
}
