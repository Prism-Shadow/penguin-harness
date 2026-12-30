/**
 * A canvas in a frame as high as the window: a sheet that starts whole, and can be moved, zoomed
 * (use-view.ts) and seen on the full screen. On a phone it is a part of the page like any other.
 */
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { useEscLayer } from "@prismshadow/penguin-ui/site";
import { S } from "../../../lib/strings";
import type { IconName } from "../../../../../ui/src/components/icons/icons";
import { MapIcon } from "../map-icon";
import { useFullScreen } from "./use-full-screen";
import { useView } from "./use-view";
import "./canvas.css";

export function Canvas({
  label,
  hint,
  onEscape,
  children,
}: {
  label: string;
  /** In the corner, whatever the sheet shows. */
  hint: ReactNode;
  /** What Esc does before it leaves the full screen; null while there is nothing. */
  onEscape: (() => void) | null;
  children: ReactNode;
}) {
  const canvas = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const space = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const { scale, fitted, zoomIn, zoomOut, actual, fit } = useView(frame, space, sheet);
  const [full, toggleFull] = useFullScreen(canvas);
  useEscLayer(full || onEscape !== null, onEscape ?? toggleFull);

  useEffect(() => {
    const acts: Record<string, () => void> = {
      "+": zoomIn,
      "=": zoomIn,
      "-": zoomOut,
      0: fit,
      f: toggleFull,
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const act = acts[event.key.toLowerCase()];
      if (!act || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
      const on = canvas.current!;
      if (!full && !on.matches(":hover, :focus-within")) return;
      event.preventDefault();
      act();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [fit, full, toggleFull, zoomIn, zoomOut]);

  const words = S.map.canvas;
  const button = (name: string, act: () => void, icon: IconName) => (
    <button type="button" aria-label={name} title={name} onClick={act}>
      <MapIcon name={icon} />
    </button>
  );
  return (
    <div ref={canvas} className="cv" data-full={full ? "" : undefined}>
      {/* Focusable, so that the arrow keys scroll it. */}
      <div ref={frame} className="cv-frame" role="region" aria-label={label} tabIndex={0}>
        <div ref={space} className="cv-space">
          <div ref={sheet} className="cv-sheet">
            {children}
          </div>
        </div>
      </div>
      {hint && <div className="cv-hint">{hint}</div>}
      <div className="cv-tools" role="group" aria-label={label}>
        {button(words.out, zoomOut, "minus")}
        <button
          type="button"
          className="cv-percent"
          aria-label={words.actual}
          title={words.actual}
          onClick={actual}
        >
          {Math.round(scale * 100)}%
        </button>
        {button(words.in, zoomIn, "plus")}
        <button
          type="button"
          className="cv-fit"
          aria-label={words.fit}
          title={words.fit}
          disabled={fitted}
          onClick={fit}
        >
          {words.fitShort}
        </button>
        {button(full ? words.leave : words.full, toggleFull, full ? "cornersIn" : "cornersOut")}
      </div>
    </div>
  );
}
