/**
 * PaneStatus: where a pane says the state of something it waits on — the machine its files are
 * on, out of reach — in the words a composer's cover holds (`ComposerCover`: a title, the live
 * status row, a muted note), without taking what the pane already shows. Two places:
 *
 * - `band`: a band across the pane's foot, under what the pane keeps showing (a listing, an open
 *   file), on the pane's own surface and rule. It takes its room from the bottom of the pane, so
 *   nothing above it moves.
 * - `body`: the pane's whole body, centred, while the pane has nothing of its own to show yet.
 *
 * The region is a polite live region present from the first paint, empty while there is nothing
 * to say, so a status is announced when it comes and its words when they change. It never takes
 * focus from the pane: a press that held focus and leaves as the words change hands it to the
 * status's first press, and focus held in the status when it goes returns to `returnFocus`.
 */
import { useLayoutEffect, useRef } from "react";
import type { FocusEvent, ReactNode } from "react";
import { FOCUSABLE_SELECTOR } from "../../overlays/esc-layers/esc-layers";

export type PaneStatusPlacement = "band" | "body";

const PLACEMENT: Record<PaneStatusPlacement, string> = {
  band: "flex shrink-0 justify-center border-t border-line bg-surface px-3 py-2.5",
  body: "flex min-h-0 flex-1 items-center justify-center overflow-auto p-6",
};

export interface PaneStatusProps {
  /** What to say (`ComposerCover`); null or false while there is nothing to say. */
  children?: ReactNode;
  placement?: PaneStatusPlacement;
  /** Where focus goes when the status goes while one of its presses had it. */
  returnFocus?: () => HTMLElement | null | undefined;
  className?: string;
}

export function PaneStatus({
  children,
  placement = "band",
  returnFocus,
  className = "",
}: PaneStatusProps) {
  const ref = useRef<HTMLDivElement>(null);
  /** The press in the status that has focus — or had it when it was removed, which is ours to mend. */
  const held = useRef<Element | null>(null);
  const shown = children !== undefined && children !== null && children !== false;
  useLayoutEffect(() => {
    const press = held.current;
    if (press === null || press.isConnected) return;
    held.current = null;
    const region = ref.current;
    const active = document.activeElement;
    if (active !== null && active !== document.body && active !== region) return;
    const first = shown ? region?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR) : null;
    if (first !== null && first !== undefined) first.focus();
    else returnFocus?.()?.focus();
  });
  return (
    <div
      ref={ref}
      role="status"
      data-slot="pane-status"
      data-placement={shown ? placement : undefined}
      onFocus={(event: FocusEvent<HTMLDivElement>) => {
        held.current = event.target;
      }}
      onBlur={(event: FocusEvent<HTMLDivElement>) => {
        const left = event.target;
        // Settled after the commit that may be removing it: a press removed while it held focus
        // stays held for the commit to mend; focus the reader moved elsewhere is let go.
        queueMicrotask(() => {
          if (held.current !== left || !left.isConnected) return;
          if (ref.current?.contains(document.activeElement) !== true) held.current = null;
        });
      }}
      className={shown ? `${PLACEMENT[placement]} ${className}` : ""}
    >
      {shown && children}
    </div>
  );
}
