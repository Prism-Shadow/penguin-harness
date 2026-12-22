/**
 * The whole world in the corner, with the part on screen marked: while the map moves, or with the
 * pointer in the corner. At rest it lies on nothing.
 */
import { useEffect, useRef } from "react";
import type { MouseEvent } from "react";
import type { Camera, Rect } from "../../lib/map/geometry";
import type { MapLayout } from "../../lib/map/layout";
import { S } from "../../lib/strings";

export function Minimap({
  layout,
  view,
  where,
  shown,
  watch,
  onPoint,
}: {
  layout: MapLayout;
  view: Rect;
  where: string;
  shown: boolean;
  /** Calls back with every camera, starting with the current one; returns how to stop. */
  watch: (watcher: (camera: Camera) => void) => () => void;
  onPoint: (x: number, y: number) => void;
}) {
  const frameRef = useRef<SVGRectElement>(null);
  const { w, h } = layout.size;
  useEffect(
    () =>
      watch(({ x, y, z }) => {
        const mark = frameRef.current;
        if (!mark) return;
        const left = Math.max(0, -x / z);
        const top = Math.max(0, -y / z);
        // Never smaller than a mark the eye can find.
        const least = w / 24;
        mark.setAttribute("x", String(left));
        mark.setAttribute("y", String(top));
        mark.setAttribute("width", String(Math.max(least, Math.min(w, (view.w - x) / z) - left)));
        mark.setAttribute("height", String(Math.max(least, Math.min(h, (view.h - y) / z) - top)));
      }),
    // `watch` is a fresh function each render over the same set of watchers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [w, h, view.w, view.h],
  );
  const region = where.split("/", 1)[0];
  const onClick = (event: MouseEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    onPoint(
      ((event.clientX - box.left) / box.width) * w,
      ((event.clientY - box.top) / box.height) * h,
    );
  };
  return (
    <button
      type="button"
      className="map-minimap"
      data-shown={shown ? "" : undefined}
      tabIndex={-1}
      aria-label={S.map.minimap}
    >
      <svg viewBox={`0 0 ${w} ${h}`} onClick={onClick}>
        {[...layout.places.values()]
          .filter((place) => place.depth === 0)
          .map(({ id, rect }) => (
            <rect
              key={id}
              x={rect.x}
              y={rect.y}
              width={rect.w}
              height={rect.h}
              data-here={id === region ? "" : undefined}
            />
          ))}
        <rect ref={frameRef} className="map-minimap-frame" rx={w / 120} />
      </svg>
    </button>
  );
}
