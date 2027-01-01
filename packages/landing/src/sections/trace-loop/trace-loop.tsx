/**
 * The RSI Loop: its words, its figure and its three steps. With room the figure is held while the
 * scroll, which stays the browser's own, goes through them.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { Phrases } from "../../components/phrases";
import { useSectionProgress } from "../../lib/scroll/progress";
import { usePrefersReducedMotion } from "../../lib/reduced-motion";
import { S } from "../../lib/strings";
import { useMedia } from "../../lib/use-media";
import { useStage } from "../stage/stage";
import { TraceFigure } from "./figure";
import { BEATS, placeAt, ringOn, STEP_OF, STEPS } from "./scene";
import { traceLoopStrings } from "./strings";
import { TallFigure } from "./tall";
import "./trace-loop.css";

const ROOM = "(min-width: 1180px) and (min-height: 660px)";
/** The navigation bar the held figure stands under. */
const NAV = 57;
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
    director.stations.set("loop", {
      window: picture.current,
      stance: ({ x, y, width, height }) => {
        const ring = ringOn(width, height);
        return { ...ring, x: x + ring.x, y: y + ring.y };
      },
    });
    director.redraw();
    return () => {
      director.stations.delete("loop");
      director.run = null;
    };
  }, [director, room]);
  /** The light on the stage's ring is the Agent's work. */
  const onRound = useCallback(
    (angle: number) => {
      if (director) director.run = { angle, light: 1, disorder: 0 };
    },
    [director],
  );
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
            <h2 className="look-title">
              <Phrases>{S.rsiLoop.title}</Phrases>
            </h2>
          </div>
          {room ? (
            <div className="tl-picture">
              <div ref={picture} className="tl-seat">
                <TraceFigure beat={beat} still={still} where={where} onRound={onRound} />
              </div>
              <ol className="tl-steps" data-quiet>
                {STEPS.map((id, i) => (
                  <li
                    key={id}
                    data-state={still ? "all" : i === step ? "now" : i < step ? "done" : "ahead"}
                  >
                    <strong>{T.steps[id].name}</strong>
                    <span>{i === 0 && beat === BEATS.length - 1 ? T.again : T.steps[id].note}</span>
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
