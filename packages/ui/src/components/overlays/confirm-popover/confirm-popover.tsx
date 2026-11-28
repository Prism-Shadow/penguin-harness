/**
 * A confirm popover: the one decision an action needs, asked beside the control that started it —
 * a store's Get button asking where the app goes before it downloads. On a wide screen it hangs
 * from its anchor (under it, or over it when there is more room above), lined up with the anchor's
 * start or end edge and kept inside the viewport; on a phone it is a sheet on the bottom edge over
 * a scrim, where a panel beside a small button would be cramped.
 *
 * It is a dialog for the keyboard (`useDialogLayer`): opening moves focus in — to the element
 * marked `data-autofocus` when there is one, the action a reader most likely wants, else to the
 * first control — Tab stays inside, Escape closes it only while it is the topmost layer, and
 * closing hands focus back to whatever opened it. A press outside it closes it too, except on the
 * anchor itself, whose own press decides (a trigger toggles). A scroll or a resize places it
 * again rather than closing it, so a decision half made is not lost.
 *
 * It portals to `document.body` on the `popover` layer, above a dialog: a dialog the popover
 * opens lands under it, so the host closes the popover first. Motion is declared
 * (`data-presence`, from the side it opens from); the theme times it and reduced motion stills it.
 *
 * Props only: what it asks, its words and its buttons are the caller's.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { FOCUSABLE_SELECTOR, useDialogLayer } from "../esc-layers/esc-layers";

/** The gap between the anchor and the panel, and the panel's least distance from the viewport's edge, in px. */
const GAP = 6;
const MARGIN = 8;

/** Narrower than the `sm` breakpoint the popover is a sheet on the bottom edge. */
const SHEET_QUERY = "(max-width: 39.99rem)";

const sheetNow = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia(SHEET_QUERY).matches;

interface Place {
  left: number;
  top?: number;
  bottom?: number;
  /** It opens over the anchor: it enters from below. */
  up: boolean;
  maxHeight: number;
}

export interface ConfirmPopoverProps {
  open: boolean;
  onClose: () => void;
  /** What it hangs from: the control that opened it, or a box around it. */
  anchor: RefObject<HTMLElement | null>;
  /** The dialog's accessible name. */
  label: string;
  /** Which of the anchor's edges the panel lines up with on a wide screen. */
  align?: "start" | "end";
  /** The panel's width on a wide screen (a phone's sheet takes the whole width). */
  widthClass?: string;
  children: ReactNode;
}

export function ConfirmPopover({
  open,
  onClose,
  anchor,
  label,
  align = "end",
  widthClass = "sm:w-80",
  children,
}: ConfirmPopoverProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const { onKeyDown } = useDialogLayer(open, panelRef, onClose);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [sheet, setSheet] = useState(sheetNow);
  const [place, setPlace] = useState<Place | null>(null);

  const measure = useCallback(() => {
    const target = anchor.current;
    const panel = panelRef.current;
    if (!open || target === null || panel === null) return;
    const rect = target.getBoundingClientRect();
    const width = panel.offsetWidth;
    const height = panel.offsetHeight;
    const wanted = align === "end" ? rect.right - width : rect.left;
    const left = Math.max(MARGIN, Math.min(wanted, window.innerWidth - width - MARGIN));
    const below = window.innerHeight - rect.bottom - GAP - MARGIN;
    const above = rect.top - GAP - MARGIN;
    const up = height > below && above > below;
    setPlace({
      left,
      up,
      maxHeight: Math.max(0, up ? above : below),
      ...(up ? { bottom: window.innerHeight - rect.top + GAP } : { top: rect.bottom + GAP }),
    });
  }, [open, align, anchor]);

  // Placed before the first paint, and again once its own size is known.
  useLayoutEffect(() => {
    if (!open) {
      setPlace(null);
      return;
    }
    setSheet(sheetNow());
    measure();
  }, [open, measure]);

  // A scroll or a resize places it again; a resize across the breakpoint turns it into a sheet.
  useEffect(() => {
    if (!open) return;
    const onScroll = (e: Event) => {
      if (panelRef.current?.contains(e.target as Node)) return;
      measure();
    };
    const onResize = () => {
      setSheet(sheetNow());
      measure();
    };
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open, measure]);

  // A press outside closes it; the anchor's own press is the trigger's to decide.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target) || anchor.current?.contains(target)) return;
      onCloseRef.current();
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open, anchor]);

  // Focus goes in once the panel is placed (a hidden panel cannot take it): to the marked
  // action, else to the first control.
  const placed = sheet || place !== null;
  useEffect(() => {
    const panel = panelRef.current;
    if (!open || !placed || panel === null) return;
    const marked = panel.querySelector<HTMLElement>("[data-autofocus]");
    if (marked !== null) marked.focus();
    else if (!panel.contains(document.activeElement)) {
      (panel.querySelector<HTMLElement>(FOCUSABLE_SELECTOR) ?? panel).focus();
    }
  }, [open, placed]);

  if (!open) return null;
  const side = sheet ? "bottom" : place?.up ? "bottom" : "top";
  return createPortal(
    <>
      {sheet && (
        <div
          aria-hidden
          data-backdrop="enter"
          className="ui-scrim fixed inset-0 z-popover bg-[var(--ui-overlay-backdrop)]"
          onMouseDown={() => onCloseRef.current()}
        />
      )}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        data-presence="enter"
        data-side={side}
        data-confirm-popover={sheet ? "sheet" : "anchored"}
        onKeyDown={onKeyDown}
        style={
          sheet
            ? undefined
            : place === null
              ? { left: 0, top: 0, visibility: "hidden" }
              : {
                  left: place.left,
                  maxHeight: place.maxHeight,
                  ...(place.top !== undefined ? { top: place.top } : {}),
                  ...(place.bottom !== undefined ? { bottom: place.bottom } : {}),
                }
        }
        className={`ui-glass fixed z-popover overflow-y-auto border border-line bg-overlay p-4 shadow-lg ${
          sheet
            ? "inset-x-0 bottom-0 max-h-[85dvh] rounded-t-lg pb-6"
            : `max-w-[calc(100vw-1rem)] rounded-md ${widthClass}`
        }`}
      >
        {children}
      </div>
    </>,
    document.body,
  );
}
