/** The time axis of the timeline (timeline-chart.tsx): its ticks, and dragging across them to zoom. */
import { useEffect, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  TimelineBar,
  TimelineLane,
  TimelineLaneLabel,
  TimelineLaneTrack,
  TimelineTick,
  cn,
} from "@prismshadow/penguin-kit";
import { humanizeDuration } from "@prismshadow/penguin-web/internal";

/** Zoom range (time-axis multiplier): 1 is the whole round in the room the lanes have. */
export const ZOOM_MIN = 1;
export const ZOOM_MAX = 24;
/** The lanes' label column (the kit's `--timeline-label` default), in px at the root's 16px. */
const LABEL_PX = 96;
/**
 * A lane's label as the cover of its column: as tall as the lane, so a bar scrolling under the
 * sticky column never shows above or below the words.
 */
export const LABEL_COVER = "flex items-center justify-end self-stretch";
/** The least room per axis label: '1m57s' at 12px with the air two labels need between them. */
const TICK_PITCH_PX = 72;
/** Minimum horizontal drag distance (px) on the time-axis track before range selection activates. */
const DRAG_MIN_PX = 6;

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Convert the visible drag to a fraction of the full, possibly panned time axis. */
export function computeTimelineRangeZoom({
  startX,
  endX,
  clientWidth,
  scrollLeft,
  currentZoom,
  containerLeft,
  labelWidth,
}: {
  startX: number;
  endX: number;
  clientWidth: number;
  scrollLeft: number;
  currentZoom: number;
  containerLeft: number;
  labelWidth: number;
}) {
  const room = clientWidth - labelWidth;
  if (room <= 0) return null;
  const trackStart = containerLeft + labelWidth;
  const trackEnd = containerLeft + clientWidth;
  const a = clamp(startX, trackStart, trackEnd);
  const b = clamp(endX, trackStart, trackEnd);
  const leftInView = Math.min(a, b) - trackStart;
  const rightInView = Math.max(a, b) - trackStart;
  const spanPx = rightInView - leftInView;
  if (spanPx < DRAG_MIN_PX) return null;

  const currentTrackWidth = room * currentZoom;
  const safeScrollLeft = clamp(scrollLeft, 0, currentTrackWidth - room);
  const startFrac = clamp((leftInView + safeScrollLeft) / currentTrackWidth, 0, 1);
  const endFrac = clamp((rightInView + safeScrollLeft) / currentTrackWidth, startFrac, 1);
  const spanFrac = endFrac - startFrac;
  if (spanFrac <= 0) return null;

  const zoom = clamp(1 / spanFrac, ZOOM_MIN, ZOOM_MAX);
  const nextTrackWidth = room * zoom;
  const nextMaxScroll = Math.max(0, nextTrackWidth - room);
  const centerFrac = (startFrac + endFrac) / 2;
  const nextScrollLeft = clamp(centerFrac * nextTrackWidth - room / 2, 0, nextMaxScroll);

  return {
    startFrac,
    endFrac,
    zoom,
    scrollLeft: nextScrollLeft,
  };
}

export type TimelineRangeZoomResult = NonNullable<ReturnType<typeof computeTimelineRangeZoom>>;

/** The sticky column uses rem units, so measure it at the current text size. */
export function measureLabelWidth(el: HTMLElement): number {
  const label = el.querySelector<HTMLElement>('[data-slot="timeline-lane-label"]');
  return label?.getBoundingClientRect().width || LABEL_PX;
}

/**
 * Time-tick row: an axis lane with up to five ticks and drag-to-select range zoom. The first and
 * last label are aligned inward, so the scroll container never clips one.
 */
export function Ticks({
  total,
  view,
  scrollRef,
  zoomRef,
  onRangeZoom,
}: {
  total: number;
  /**
   * The stretch of the round the ticks are laid over, as fractions of it, and its width (px):
   * what is in view less the edge fades a panned track shows, so no tick label is faded.
   */
  view: { start: number; end: number; room: number };
  scrollRef: { readonly current: HTMLDivElement | null };
  zoomRef: { readonly current: number };
  onRangeZoom: (range: TimelineRangeZoomResult) => void;
}) {
  // Up to five ticks across what is in view, so the first always stands at the track's visible
  // start and the last at its end, however far the lanes are zoomed and panned; a narrow track
  // gets as many as fit with room for their labels.
  const count = clamp(Math.floor(view.room / TICK_PITCH_PX) + 1, 2, 5);
  const fracs = Array.from(
    { length: count },
    (_, i) => view.start + ((view.end - view.start) * i) / (count - 1),
  );
  const [drag, setDrag] = useState<{
    pointerId: number;
    startX: number;
    el: HTMLDivElement;
  } | null>(null);
  const [selection, setSelection] = useState<TimelineRangeZoomResult | null>(null);

  useEffect(() => {
    if (!drag) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      if (drag.el.hasPointerCapture(drag.pointerId)) drag.el.releasePointerCapture(drag.pointerId);
      setDrag(null);
      setSelection(null);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [drag]);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || drag || !e.isPrimary) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ pointerId: e.pointerId, startX: e.clientX, el: e.currentTarget });
  };

  const rangeAt = (endX: number) => {
    const el = scrollRef.current;
    if (!el || !drag) return null;
    return computeTimelineRangeZoom({
      startX: drag.startX,
      endX,
      clientWidth: el.clientWidth,
      scrollLeft: el.scrollLeft,
      currentZoom: zoomRef.current,
      containerLeft: el.getBoundingClientRect().left + el.clientLeft,
      labelWidth: measureLabelWidth(el),
    });
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (drag?.pointerId === e.pointerId) setSelection(rangeAt(e.clientX));
  };

  const onPointerCancel = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (drag?.pointerId !== e.pointerId) return;
    setDrag(null);
    setSelection(null);
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (drag?.pointerId !== e.pointerId) return;
    const range = rangeAt(e.clientX);
    onPointerCancel(e);
    if (range) onRangeZoom(range);
  };

  return (
    <TimelineLane>
      <TimelineLaneLabel className={LABEL_COVER} />
      <TimelineLaneTrack
        className="cursor-crosshair select-none touch-pan-y"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onLostPointerCapture={onPointerCancel}
      >
        {selection && (
          <TimelineBar
            start={selection.startFrac}
            end={selection.endFrac}
            aria-hidden
            variant="range"
          />
        )}
        {fracs.map((f, i) => (
          <TimelineTick
            key={i}
            at={f}
            className={cn(
              "pointer-events-none tabular-nums text-muted-foreground",
              i === 0 && "translate-x-0",
              i === fracs.length - 1 && "-translate-x-full",
            )}
          >
            {humanizeDuration(f * total)}
          </TimelineTick>
        ))}
      </TimelineLaneTrack>
    </TimelineLane>
  );
}
