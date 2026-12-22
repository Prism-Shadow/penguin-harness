/**
 * The changes of page that are not like the others:
 *
 * - "conversation": one conversation gives way to another. The slots time it differently
 *   (PageSlot), so it is marked on the page area (`data-page-switch`) from the commit that makes the
 *   change until the new page has faded in.
 * - "sent": New chat becomes the conversation its first message created. The slots fade as for any
 *   page, and the composer stays where it is meanwhile (composer-hold.ts).
 *
 * The mark is set on the element, not rendered: it describes the change, not the page, and taking
 * it away must not render the pages again.
 */
import { useInsertionEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { useNavigationType } from "react-router";
import { pageSessionId, sessionAppPair, type OpenPage } from "@prismshadow/penguin-web/internal";
import {
  DRAFT_SESSION_ID,
  parkedDraftIdOf,
} from "@prismshadow/penguin-library-session/web/chat/draft-sessions";
import { timing } from "../motion";
import { holdComposer } from "./composer-hold";

type Page = Pick<OpenPage, "kind" | "path" | "sessionHost" | "id">;

/** The page a change is told by: a conversation, also while an app docked beside it has the focus. */
export function pageOnScreen(
  layout: Parameters<typeof sessionAppPair>[0],
  current: OpenPage | null,
): OpenPage | null {
  return sessionAppPair(layout)?.session ?? current;
}

function isDraft(page: Page): boolean {
  const id = pageSessionId(page as OpenPage);
  return id === DRAFT_SESSION_ID || parkedDraftIdOf(id) !== null;
}

/**
 * How `from` gives way to `to`, for these two. A draft's conversation takes over its
 * history entry (`replace`); opening another conversation from the draft adds one.
 */
export function pageSwitch(
  from: Page | null,
  to: Page | null,
  replaced: boolean,
): "conversation" | "sent" | undefined {
  if (from?.kind !== "session" || to?.kind !== "session" || from.id === to.id) return undefined;
  return replaced && isDraft(from) && !isDraft(to) ? "sent" : "conversation";
}

/** Marks a switch of conversation on `area`, and holds the composer through a first send. */
export function usePageSwitch(area: RefObject<HTMLElement | null>, current: OpenPage | null): void {
  const replaced = useNavigationType() === "REPLACE";
  const latest = useRef({ current, replaced });
  latest.current = { current, replaced };
  const shown = useRef(current);
  const change = useRef<{ kind: "conversation" | "sent"; from: string } | null>(null);
  const id = current?.id;
  // Before any layout effect: one inside a page that measures something makes the browser start
  // the slots' transitions there and then, so the mark they are timed by must already be on.
  useInsertionEffect(() => {
    const { current: to, replaced: byReplace } = latest.current;
    const from = shown.current;
    shown.current = to;
    const kind = pageSwitch(from, to, byReplace);
    change.current = from && kind ? { kind, from: from.id } : null;
    if (kind === "conversation" && area.current) area.current.dataset.pageSwitch = kind;
    else delete area.current?.dataset.pageSwitch;
  }, [area, id]);
  useLayoutEffect(() => {
    const el = area.current;
    const made = change.current;
    if (!el || !made) return;
    if (made.kind === "sent") return holdComposer(el, made.from);
    const timer = setTimeout(
      () => delete el.dataset.pageSwitch,
      Number(timing("effects-default").duration) || 0,
    );
    return () => clearTimeout(timer);
  }, [area, id]);
}
