/**
 * The RSI Loop: its words, its figure and its three steps. With room the figure is held while the
 * scroll, which stays the browser's own, goes through them.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { FocusHeading, useSectionProgress } from "../../lib/scroll";
import { usePrefersReducedMotion } from "../../lib/reduced-motion";
import { S } from "../../lib/strings";
import { useMedia } from "../../lib/use-media";
import type { Station } from "../stage/director";
import { useStage } from "../stage/stage";
import { TraceFigure } from "./figure";
import { BEATS, placeAt, STEP_OF, STEPS } from "./scene";
import { traceLoopStrings } from "./strings";
import { TallFigure } from "./tall";
import "./trace-loop.css";

const ROOM = "(min-width: 1180px) and (min-height: 660px)";
/** The navigation bar the held figure stands under. */
const NAV = 57;
/** Where the light on the stage's ring stands in each beat: once round, back to the beginning. */
const RUN = [-2.6, -0.9, 0.9, 3.1] as const;

/** The stage's ring lies round the figure's floor; on a narrow screen it stays with the first screen. */
const roundTheFloor: Station["stance"] = ({ x, y, width, height }) => {
  return {
    x: x + width / 2,
    y: y + height * 0.33,
    radius: Math.min(width * 0.5, 840),
    spread: 0.42,
    open: 1,
    turn: 0,
    lean: 1.28,
    roll: 0,
  };
};

/** The beat whose picture says most when nothing moves. */
const STILL = 2;

export function TraceLoop() {
  const { locale } = useSiteLocale();
  const T = traceLoopStrings(locale);
  const room = useMedia(ROOM);
  const still = usePrefersReducedMotion();
  const held = room && !still;
  const [now, setNow] = useState(0);
  const way = useRef(0);
  const beat = still ? STILL : now;
  const step = STEP_OF[beat]!;
  const track = useSectionProgress<HTMLDivElement>(
    ({ top, height }, screen) => {
      const stretch = height - (screen - NAV);
      return stretch > 0 ? Math.min(1, Math.max(0, (NAV - top) / stretch)) : 0;
    },
    (progress) => {
      if (!held) return;
      const place = placeAt(progress);
      way.current = place.way;
      setNow(place.beat);
    },
  );
  const director = useStage();
  const picture = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!director || !picture.current || !room) return;
    director.stations.set("loop", { window: picture.current, stance: roundTheFloor });
    director.redraw();
    return () => {
      director.stations.delete("loop");
      director.run = null;
    };
  }, [director, room]);
  useEffect(() => {
    if (!director || !room) return;
    director.run = { angle: RUN[beat]!, light: 1, disorder: beat === 2 ? 0.3 : 0 };
    if (held && beat === BEATS.length - 1) director.signal("pass");
  }, [director, beat, held, room]);
  const where = useCallback(() => (still ? STILL : way.current), [still]);

  return (
    <section className="tl">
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
          <div className="tl-words" data-quiet>
            <FocusHeading
              point={S.rsiLoop.title}
              rest={S.rsiLoop.lead}
              className="look-title look-title-lines"
            />
          </div>
          {room ? (
            <div ref={picture} className="tl-picture">
              <TraceFigure beat={beat} still={still} where={where} />
              <ol className="tl-steps" data-quiet>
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
            </div>
          ) : (
            <TallFigure />
          )}
        </div>
      </div>
    </section>
  );
}
