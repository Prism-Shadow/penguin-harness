/**
 * The RSI Loop: its words, its figure and its five steps. With room the figure is held while the
 * scroll, which stays the browser's own, goes through the steps.
 */
import { useCallback, useRef, useState } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { FocusHeading, useSectionProgress } from "../../lib/flight";
import { usePrefersReducedMotion } from "../../lib/reduced-motion";
import { S } from "../../lib/strings";
import { useMedia } from "../../lib/use-media";
import { TraceFigure } from "./figure";
import { placeAt, STEPS } from "./scene";
import { traceLoopStrings } from "./strings";
import { TallFigure } from "./tall";
import "./trace-loop.css";

const ROOM = "(min-width: 1180px) and (min-height: 660px)";
/** The navigation bar the held figure stands under. */
const NAV = 57;
/** The step whose picture says most when nothing moves. */
const STILL = 2;

export function TraceLoop() {
  const { locale } = useSiteLocale();
  const T = traceLoopStrings(locale);
  const room = useMedia(ROOM);
  const still = usePrefersReducedMotion();
  const held = room && !still;
  const [now, setNow] = useState(0);
  const way = useRef(0);
  const step = still ? STILL : now;
  const track = useSectionProgress<HTMLDivElement>(
    ({ top, height }, screen) => {
      const stretch = height - (screen - NAV);
      return stretch > 0 ? Math.min(1, Math.max(0, (NAV - top) / stretch)) : 0;
    },
    (progress) => {
      if (!held) return;
      const place = placeAt(progress);
      way.current = place.way;
      setNow(place.step);
    },
  );
  const where = useCallback(() => (still ? STILL : way.current), [still]);

  return (
    <section className="tl dark">
      <div id="self-evolution" className="section-anchor" />
      <div id="rsi" className="section-anchor" />
      <div
        ref={track}
        id="rsi-loop"
        className="tl-track"
        data-held={held}
        data-still={room && still}
      >
        <div className="tl-hold">
          <div className="tl-words">
            <FocusHeading point={S.rsiLoop.title} rest={T.lead} className="look-title" />
          </div>
          {room ? (
            <>
              <TraceFigure step={step} still={still} where={where} />
              <ol className="tl-steps">
                {STEPS.map((id, i) => (
                  <li
                    key={id}
                    data-state={still ? "all" : i === step ? "now" : i < step ? "done" : "ahead"}
                  >
                    <strong>{T.steps[id].name}</strong>
                    <span>{T.steps[id].note}</span>
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <TallFigure />
          )}
        </div>
      </div>
    </section>
  );
}
