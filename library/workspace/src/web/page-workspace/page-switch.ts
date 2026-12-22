/**
 * The changes of page that the slots time differently (PageSlot), marked on the page area
 * (`data-page-switch`) from the commit that makes the change until the new page has faded in:
 *
 * - "conversation": one conversation gives way to another;
 * - "sent": New chat becomes the conversation its first message created. Its composer stays where
 *   it is meanwhile (composer-hold.ts).
 *
 * The mark is set on the element, not rendered: it describes the change, not the page, and taking
 * it away must not render the pages again.
 */
import { useLayoutEffect, useRef, type RefObject } from "react";
import { useNavigationType } from "react-router";
import { pageSessionId, type OpenPage } from "@prismshadow/penguin-web/internal";
import {
  DRAFT_SESSION_ID,
  parkedDraftIdOf,
} from "@prismshadow/penguin-library-session/web/chat/draft-sessions";
import { timing } from "../motion";
import { holdComposer } from "./composer-hold";

type Page = Pick<OpenPage, "kind" | "path" | "sessionHost" | "id">;

function isDraft(page: Page): boolean {
  const id = pageSessionId(page as OpenPage);
  return id === DRAFT_SESSION_ID || parkedDraftIdOf(id) !== null;
}

/**
 * How `from` gives way to `to`, for the two that are marked. A draft's conversation takes over its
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

/** Marks `area` with each change of `current` that the slots time differently. */
export function usePageSwitch(area: RefObject<HTMLElement | null>, current: OpenPage | null): void {
  const replaced = useNavigationType() === "REPLACE";
  const latest = useRef({ current, replaced });
  latest.current = { current, replaced };
  const shown = useRef(current);
  const id = current?.id;
  useLayoutEffect(() => {
    const { current: to, replaced: byReplace } = latest.current;
    const from = shown.current;
    shown.current = to;
    const el = area.current;
    const kind = pageSwitch(from, to, byReplace);
    if (!el || !from || !kind) return;
    el.dataset.pageSwitch = kind;
    const release = kind === "sent" ? holdComposer(el, from.id) : undefined;
    const end = () => delete el.dataset.pageSwitch;
    const timer = setTimeout(end, Number(timing("effects-default").duration) || 0);
    return () => {
      clearTimeout(timer);
      end();
      release?.();
    };
  }, [area, id]);
}
