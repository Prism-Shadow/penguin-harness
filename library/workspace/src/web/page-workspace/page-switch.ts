/**
 * The change of page that the slots time differently (PageSlot), marked on the page area
 * (`data-page-switch`) from the commit that makes the change until the new page has faded in:
 * "conversation", one conversation giving way to another.
 *
 * The mark is set on the element, not rendered: it describes the change, not the page, and taking
 * it away must not render the pages again.
 */
import { useLayoutEffect, useRef, type RefObject } from "react";
import type { OpenPage } from "@prismshadow/penguin-web/internal";
import { timing } from "../motion";

type Page = Pick<OpenPage, "kind" | "id">;

/** How `from` gives way to `to`, for the change that is marked. */
export function pageSwitch(from: Page | null, to: Page | null): "conversation" | undefined {
  if (from?.kind !== "session" || to?.kind !== "session" || from.id === to.id) return undefined;
  return "conversation";
}

/** Marks `area` with each change of `current` that the slots time differently. */
export function usePageSwitch(area: RefObject<HTMLElement | null>, current: OpenPage | null): void {
  const latest = useRef(current);
  latest.current = current;
  const shown = useRef(current);
  const id = current?.id;
  useLayoutEffect(() => {
    const from = shown.current;
    shown.current = latest.current;
    const el = area.current;
    const kind = pageSwitch(from, latest.current);
    if (!el || !kind) return;
    el.dataset.pageSwitch = kind;
    const end = () => delete el.dataset.pageSwitch;
    const timer = setTimeout(end, Number(timing("effects-default").duration) || 0);
    return () => {
      clearTimeout(timer);
      end();
    };
  }, [area, id]);
}
