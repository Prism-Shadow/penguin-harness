/**
 * What stands over the dock's panels while the conversation's machine is out of reach: the chat
 * page decides it (the same reading its input box's cover takes, machine-cover.tsx) and provides
 * it around the dock area; each dock surface lays it over its panel bodies (`CoveredPane` below), and
 * keeps its tab strip and its own controls usable. A conversation on this server, or on a machine
 * that is connected, provides none, and the dock is exactly as it was.
 *
 * The panel bodies stay mounted under it. The one thing a body may want to know is that it is
 * covered (`useDockCovered`): a body that would otherwise react to the outage itself — start a
 * terminal it cannot reach, drop a screen whose bytes stopped coming — holds still until the
 * cover goes. The context reaches every body, the ones the dock area portals into its surfaces
 * included: a portal keeps the context of where it is created.
 */
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  type FocusEvent,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";
import { cn } from "@prismshadow/penguin-kit";
import { useSwapFade } from "./dock-motion";

/** Whether a cover slot was handed something to show. */
export function hasCover(cover: ReactNode): boolean {
  return cover !== undefined && cover !== null && cover !== false;
}

const DockCover = createContext<ReactNode>(null);

/**
 * The conversations whose dock stands under the cover now, for the module-scope code that acts
 * for a conversation with no React context to read (starting a shell from a command): the outage
 * the cover explains is not said again in a toast. Counted, as a conversation can be on more
 * than one page at once.
 */
const coveredSessions = new Map<string, number>();

/** Whether `sessionId`'s dock stands under the cover now. */
export function dockCoveredFor(sessionId: string): boolean {
  return (coveredSessions.get(sessionId) ?? 0) > 0;
}

/**
 * Provides the cover the dock's surfaces lay over their panel bodies — null for none — for the
 * conversation `sessionId` (null: a draft).
 */
export function DockCoverProvider({
  cover,
  sessionId,
  children,
}: {
  cover: ReactNode;
  sessionId: string | null;
  children: ReactNode;
}) {
  const covered = hasCover(cover);
  useEffect(() => {
    if (!covered || sessionId === null) return;
    coveredSessions.set(sessionId, (coveredSessions.get(sessionId) ?? 0) + 1);
    return () => {
      const left = (coveredSessions.get(sessionId) ?? 1) - 1;
      if (left > 0) coveredSessions.set(sessionId, left);
      else coveredSessions.delete(sessionId);
    };
  }, [covered, sessionId]);
  return <DockCover.Provider value={cover}>{children}</DockCover.Provider>;
}

/** The cover a dock surface lays over its panel bodies; null while there is none. */
export function useDockCover(): ReactNode {
  return useContext(DockCover);
}

/** Whether the panel body this is called from stands under the cover. */
export function useDockCovered(): boolean {
  return hasCover(useContext(DockCover));
}

const FOCUSABLE =
  'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * The dock's panel bodies with the cover laid over them while `cover` is given; absent or null,
 * the bodies as they are. The bodies stay mounted (inert and unseen) under it. `className` sizes
 * the box in its parent.
 */
export function CoveredPane({
  cover,
  className,
  children,
  ref,
}: {
  cover?: ReactNode;
  className?: string;
  children: ReactNode;
  /** The pane's own box (it fades in where a dock's first tab arrives). */
  ref?: Ref<HTMLDivElement>;
}) {
  const covered = hasCover(cover);
  const paneRef = useRef<HTMLDivElement>(null);
  const coverRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const setRoot = (node: HTMLDivElement | null) => {
    rootRef.current = node;
    if (typeof ref === "function") ref(node);
    else if (ref) ref.current = node;
  };
  const focus = useCoverFocus(covered, paneRef, coverRef);
  // The cover coming or going swaps what the pane shows: the pane fades its new state in.
  useSwapFade(rootRef, covered);
  return (
    <div
      ref={setRoot}
      data-slot="covered-pane"
      {...(covered ? { "data-covered": "" } : {})}
      className={cn("relative", className)}
    >
      <div ref={paneRef} inert={covered} className={cn("h-full", covered && "invisible")}>
        {children}
      </div>
      <div
        ref={coverRef}
        data-slot="cover"
        role="status"
        onFocus={focus.onFocus}
        onBlur={focus.onBlur}
        tabIndex={covered ? -1 : undefined}
        className={cn(
          "absolute inset-0 flex items-center justify-center rounded-[inherit] outline-none",
          covered ? "overflow-y-auto bg-background px-(--dock-gutter) py-6" : "pointer-events-none",
        )}
      >
        {covered && <div className="m-auto w-full max-w-xl">{cover}</div>}
      </div>
    </div>
  );
}

/**
 * Focus across a cover's coming and going: focus in the covered bodies when a cover comes moves
 * to the cover's first control (or the cover itself); a control the cover removes while it holds
 * focus hands it to the cover's first one; focus in the cover when it goes returns to what had it
 * in the bodies, while that is still there. Focus anywhere else is never taken.
 */
function useCoverFocus(
  covered: boolean,
  contentRef: RefObject<HTMLElement | null>,
  coverRef: RefObject<HTMLElement | null>,
) {
  const was = useRef(covered);
  const held = useRef<Element | null>(null);
  const left = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const coverEl = coverRef.current;
    const content = contentRef.current;
    const active = document.activeElement;
    const lost = active === null || active === document.body || active === coverEl;
    const first = () =>
      coverEl?.querySelector<HTMLElement>(FOCUSABLE) ?? (covered ? coverEl : null);
    if (covered && !was.current) {
      if (content !== null && active !== null && content.contains(active)) {
        left.current = active instanceof HTMLElement ? active : null;
        first()?.focus();
      }
    } else if (covered) {
      if (held.current !== null && !held.current.isConnected && lost) first()?.focus();
    } else if (was.current && held.current !== null && lost) {
      const before = left.current;
      if (before !== null && before.isConnected && content?.contains(before) === true)
        before.focus();
    }
    if (!covered) {
      held.current = null;
      left.current = null;
    }
    was.current = covered;
  });
  return {
    onFocus: (event: FocusEvent<HTMLElement>) => {
      held.current = event.target;
    },
    onBlur: (event: FocusEvent<HTMLElement>) => {
      const leaving = event.target;
      queueMicrotask(() => {
        if (held.current !== leaving || !leaving.isConnected) return;
        if (coverRef.current?.contains(document.activeElement) !== true) held.current = null;
      });
    },
  };
}
