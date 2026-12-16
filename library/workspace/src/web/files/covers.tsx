/**
 * What stands over the Files panel for a while: the machine's cover while the Workspace's machine
 * is out of reach (`CoveredPane`), and the drop feedback while files are dragged over it
 * (`DropOverlay`).
 *
 * `CoveredPane` keeps the pane mounted under the cover with everything it holds, hidden and inert,
 * and moves focus across the cover's coming and going: focus in the covered content when a cover
 * comes moves to the cover's first control (or the cover itself, when it offers none); a control
 * removed from the cover while it held focus hands it to the cover's first one; and focus in the
 * cover when it goes returns to what had it in the content when the cover came, while that is
 * still there. Focus anywhere else is never taken.
 */
import { useLayoutEffect, useRef, type FocusEvent, type ReactNode, type RefObject } from "react";
import { Badge, cn } from "@prismshadow/penguin-kit";
import { PaperclipIcon } from "lucide-react";
import { useSwapFade } from "../motion";

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Whether a cover slot was handed something to show. */
function hasCover(cover: ReactNode): boolean {
  return cover !== undefined && cover !== null && cover !== false;
}

function useCoverFocus(
  covered: boolean,
  contentRef: RefObject<HTMLElement | null>,
  coverRef: RefObject<HTMLElement | null>,
) {
  const was = useRef(covered);
  /** What in the cover has focus — or had it when it was removed, which is the cover's to mend. */
  const held = useRef<Element | null>(null);
  /** What had focus in the content when the cover came. */
  const left = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const cover = coverRef.current;
    const content = contentRef.current;
    const active = document.activeElement;
    const lost = active === null || active === document.body || active === cover;
    const first = () =>
      cover?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR) ?? (covered ? cover : null);
    if (covered && !was.current) {
      if (content !== null && active !== null && content.contains(active)) {
        left.current = active instanceof HTMLElement ? active : null;
        first()?.focus();
      }
    } else if (covered) {
      if (held.current !== null && !held.current.isConnected && lost) first()?.focus();
    } else if (was.current && held.current !== null && lost) {
      const before = left.current;
      const back =
        before !== null && before.isConnected && content?.contains(before) === true
          ? before
          : null;
      back?.focus();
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
      // Settled after the commit that may be removing it: a control removed while it held focus
      // stays held for the commit to mend; focus the reader moved elsewhere is let go.
      queueMicrotask(() => {
        if (held.current !== leaving || !leaving.isConnected) return;
        if (coverRef.current?.contains(document.activeElement) !== true) held.current = null;
      });
    },
  };
}

/**
 * A pane with a cover laid over it while `cover` is given; absent or null, the pane as it is. The
 * root is the pane's box: `className` sizes it in its parent, and the pane inside fills it.
 */
export function CoveredPane({
  cover,
  className,
  children,
}: {
  cover?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const covered = hasCover(cover);
  const paneRef = useRef<HTMLDivElement>(null);
  const coverRef = useRef<HTMLDivElement>(null);
  const focus = useCoverFocus(covered, paneRef, coverRef);
  // A cover arriving or lifting swaps what the pane shows: the next view fades in.
  const boxRef = useRef<HTMLDivElement>(null);
  useSwapFade(boxRef, covered);
  return (
    <div
      ref={boxRef}
      data-slot="covered-pane"
      {...(covered ? { "data-covered": "" } : {})}
      className={cn("relative rounded-[inherit]", className)}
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
          "absolute inset-0 flex items-center justify-center rounded-[inherit] focus:outline-none",
          covered ? "overflow-y-auto bg-background px-4 py-6" : "pointer-events-none",
        )}
      >
        {covered && <div className="m-auto w-full max-w-xl">{cover}</div>}
      </div>
    </div>
  );
}

/**
 * Drop feedback over the panel: a dashed frame inside its edge and a label naming the directory
 * the files will land in. Pure feedback: the hit test stays on the rows underneath, which is how a
 * folder row can be the target.
 */
export function DropOverlay({ title }: { title: string }) {
  return (
    // Drawn last in the panel, so it paints over the panes without a layer of its own.
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 flex items-end justify-center rounded-[inherit] p-3"
    >
      <div className="absolute inset-1 rounded-lg border-2 border-dashed border-ring bg-background/40" />
      <Badge variant="outline" className="relative max-w-full bg-background">
        <PaperclipIcon />
        <span className="truncate">{title}</span>
      </Badge>
    </div>
  );
}
