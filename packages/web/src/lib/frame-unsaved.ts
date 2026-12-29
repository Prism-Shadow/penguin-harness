/**
 * An app page with words nobody has saved. An app's page is a document of its own, so it says so,
 * and the app asks before it ends the page:
 *
 * - `{ type: "penguin:unsaved", unsaved }`, from the page: whether it holds edits that aren't saved.
 *   A page that draws with the kit says it by itself (packages/kit/src/workbench/page-root.tsx).
 *
 * The question is the app's own, in its words, and nothing of the page's is in it. A page only gets
 * it asked: "Discard" always ends the page, whatever it says meanwhile. A page that says nothing
 * ends as it always did.
 *
 * An app runs on while the person is elsewhere in PenguinHarness, so going to another page asks
 * nothing. What ends it asks: its × and its Reload (dock-close-guard.ts), another Project
 * ({@link leaveRunningPages}), the window's close or reload and a quit. An Agent that edits the page
 * doesn't end it: the new version waits (library/workbench/src/web/workbenches/workbench-frame.tsx).
 */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { confirmDiscard, hasUnsaved, useUnsavedChanges } from "@prismshadow/penguin-kit";
import { setCloseGuard } from "./dock-close-guard";
import { useAskBeforeLeaving } from "./use-ask-before-leaving";
import "../older-plugins/unsaved";

export const UNSAVED_MESSAGE = "penguin:unsaved";

/** What `event` says of `frame`'s edits; null for anything else, or from anywhere else. */
export function unsavedReportOf(
  event: Pick<MessageEvent, "data" | "origin" | "source">,
  frame: Window | null | undefined,
  origin: string,
): boolean | null {
  if (frame === null || frame === undefined || event.source !== frame) return null;
  if (event.origin !== origin) return null;
  const data = event.data as { type?: unknown; unsaved?: unknown } | null;
  if (data === null || typeof data !== "object" || data.type !== UNSAVED_MESSAGE) return null;
  return typeof data.unsaved === "boolean" ? data.unsaved : null;
}

/** The running apps' pages with edits, each by a token of its frame, with the Project it runs in. */
const running = new Map<object, string>();

/** Whether a running app of a Project other than `projectId` (of any, without one) has edits. */
export function hasUnsavedPages(projectId?: string): boolean {
  return [...running.values()].some((project) => project !== projectId);
}

/** Whether anything here has edits: a form of the app's own or an app's page. Signing out ends both. */
export const holdsUnsaved = (): boolean => hasUnsaved() || hasUnsavedPages();

/** Takes a step that ends the running apps: at once, or after the person has discarded the edits. */
export async function leaveRunningPages(step: () => void, projectId?: string): Promise<void> {
  if (!hasUnsavedPages(projectId) || (await confirmDiscard())) step();
}

/**
 * Hears whether the page in `frame` has edits, and has the app ask before it ends it. `guard` is the
 * running app's tab key; without one the frame is a full page, which a change of address ends.
 * `page` names the document in the frame: another one has said nothing yet. Answers whether it has.
 */
export function useFrameUnsaved(
  frame: RefObject<HTMLIFrameElement | null>,
  page: string,
  projectId: string,
  guard: string | null,
): boolean {
  const [holder, setHolder] = useState<string | null>(null);
  const unsaved = holder === page;
  const shown = useRef(page);
  useLayoutEffect(() => {
    shown.current = page;
    // The page goes with its word, also where the same version comes back later.
    setHolder((last) => (last === page ? last : null));
  }, [page]);
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const said = unsavedReportOf(event, frame.current?.contentWindow, window.location.origin);
      if (said !== null) setHolder(said ? shown.current : null);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [frame]);
  useUnsavedChanges(unsaved && guard === null);
  useEffect(() => {
    if (!unsaved || guard === null) return;
    const token = {};
    running.set(token, projectId);
    setCloseGuard(guard, confirmDiscard);
    return () => {
      running.delete(token);
      setCloseGuard(guard, null);
    };
  }, [unsaved, guard, projectId]);
  useAskBeforeLeaving(unsaved);
  return unsaved;
}
