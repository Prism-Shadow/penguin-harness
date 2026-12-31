/**
 * Find-in-page: which regions have their collapsed work groups opened for a search.
 *
 * A work group mounts its rows only while it is open (features/chat/work-group.tsx), so a match
 * inside a group the reader collapsed is text the search cannot see. While a query is live, the
 * find bar (components/find/find-bar.tsx) names the regions it searches here, and the groups
 * inside exactly those regions render their rows whether or not the reader opened them. Each
 * group's own open/closed state is untouched, so clearing the list folds them back as they were.
 *
 * The flag is per region element, not global: Ctrl+F in the Session list opens nothing in the
 * conversation, and a search of the conversation leaves the subagent panel alone. A region's
 * owner (message-stream.tsx) reads its own entry with `useRegionRevealed` and hands it to its
 * groups through `FindRevealContext`, so the store has one subscriber per transcript rather than
 * one per group.
 *
 * Only the rows mount, not each row's body (a tool call's output, a thinking step's text): those
 * stay behind their own disclosure, so a reveal costs the row heads of the scoped transcript.
 *
 * The other thing a transcript withholds, history beyond the loaded window, is not hidden but
 * absent; the region says so with `data-find-more` (lib/find-dom.ts).
 */
import {
  createContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type RefObject,
} from "react";

let revealed: ReadonlySet<HTMLElement> = new Set();
/** How often the set was written: a region knows by it whether it came after the last time. */
let writes = 0;
const listeners = new Set<() => void>();
const beforeListeners = new Set<(at: Element | null) => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/**
 * Opens the collapsed groups inside exactly these regions; an empty list folds every one back.
 * Only the find bar writes this. Writing the set it already holds notifies nobody. `at` is where
 * the reader is, when the bar has taken them to a hit: its region keeps that in place.
 */
export function revealCollapsedIn(
  regions: readonly HTMLElement[],
  at: Element | null = null,
): void {
  if (regions.length === revealed.size && regions.every((region) => revealed.has(region))) return;
  for (const before of beforeListeners) before(at);
  revealed = new Set(regions);
  writes += 1;
  for (const listener of listeners) listener();
}

/** Whether every row of these regions is open to the search: a count before that is not the whole. */
export function isRevealed(regions: readonly HTMLElement[]): boolean {
  return regions.every((region) => revealed.has(region));
}

/**
 * What the find bar has open in a region: nothing, every collapsed group ("all"), or the groups
 * of what is drawn ("drawn"). The last is for a region that comes on screen while the bar searches
 * one of its kind, another conversation: the bar goes over to it a moment later, and its groups
 * are open from its first frame, so nothing in it moves then.
 *
 * `before` runs ahead of every change, while the region still stands as it was.
 */
export function useRegionRevealed(
  region: RefObject<HTMLElement | null>,
  kind: string,
  before: (at: Element | null) => void,
): "all" | "drawn" | null {
  const cameAt = useRef(writes);
  const beforeRef = useRef(before);
  useLayoutEffect(() => {
    beforeRef.current = before;
  });
  useEffect(() => {
    const listener = (at: Element | null) => beforeRef.current(at);
    beforeListeners.add(listener);
    return () => void beforeListeners.delete(listener);
  }, []);
  return useSyncExternalStore(
    subscribe,
    () => {
      if (region.current !== null && revealed.has(region.current)) return "all";
      const searched = [...revealed].some((other) => other.dataset["findRegion"] === kind);
      return searched && cameAt.current === writes ? "drawn" : null;
    },
    () => null,
  );
}

/** What a region's owner hands its work groups: whether the find bar has them open. */
export const FindRevealContext = createContext(false);
