/**
 * The RSI Loop on the dark stage. The first screen's ring turns to face the reader and closes; one
 * run goes round it, past five steps, while the real app in its middle fails an evaluation,
 * corrects the rule, passes and becomes the next version.
 *
 * On a screen with room the picture is held while the scroll takes the run round. Elsewhere, and
 * under reduced motion, the steps stand under each other beside the app and nothing is held.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { S } from "../../lib/strings";
import { FocusHeading, useSectionProgress } from "../../lib/flight";
import { usePrefersReducedMotion } from "../../lib/reduced-motion";
import { useMedia } from "../../lib/use-media";
import type { Station } from "./director";
import { LOOP_FILM } from "./films";
import { LOOP_STEPS, runAt, STEP_ANGLES, stepAt } from "./loop-run";
import { onRing, poseOf } from "./pose";
import { StepFilm } from "./step-film";
import { useStage } from "./stage";

const ROOM =
  "(min-width: 1000px) and (min-height: 660px) and (prefers-reduced-motion: no-preference)";
/** The navigation bar the held picture stands under. */
const NAV = 57;
const LAST = LOOP_STEPS.length - 1;

const ringRound: Station["stance"] = ({ x, y, width, height }, view) => {
  const wide = view.width >= 1000;
  const radius = width / 2 + (wide ? 95 : 40);
  return {
    x: x + width / 2,
    y: y + height / 2,
    radius,
    spread: 0.42,
    open: 1,
    turn: 0,
    lean: wide ? Math.acos(Math.min(0.92, (height / 2 + 40) / radius)) : 0.5,
    roll: -0.05,
  };
};

export function LoopSection() {
  const T = S.rsiLoop;
  const { locale } = useSiteLocale();
  const director = useStage();
  const held = useMedia(ROOM);
  const still = usePrefersReducedMotion();
  const film = LOOP_FILM[locale];
  // A phone has the film in the first screen; here the steps alone stand in the ring.
  const phone = useMedia("(max-width: 767px)");
  const app = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const picture = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  const at = still || phone ? LAST : Math.max(0, step);

  useEffect(() => {
    const inside = app.current ?? list.current;
    if (!director || !inside) return;
    director.stations.set("loop", { window: inside, stance: ringRound });
    director.run = still ? { angle: STEP_ANGLES[4], light: 1, disorder: 0 } : runAt(0);
    director.redraw();
    return () => {
      director.stations.delete("loop");
      director.run = null;
    };
  }, [director, still, phone]);

  const track = useSectionProgress<HTMLDivElement>(
    ({ top, height }, screen) => {
      const way = height - (screen - NAV);
      return way > 0 ? Math.min(1, Math.max(0, (NAV - top) / way)) : 0;
    },
    (progress) => {
      if (!held) return;
      setStep(stepAt(progress));
      if (director) director.run = runAt(progress);
    },
  );
  // Without the scroll to follow, the run goes where the film is.
  const played = useCallback(
    (now: number) => {
      setStep(now);
      if (director && !still)
        director.run = { angle: STEP_ANGLES[now]!, light: 1, disorder: now === 1 ? 0.75 : 0 };
    },
    [director, still],
  );
  useEffect(() => {
    if (at === LAST && !still) director?.signal("pass");
  }, [at, director, still]);

  // The steps stand where the shader draws the ring: the same pose, worked out for the page.
  const [marks, setMarks] = useState<{ x: number; y: number }[]>([]);
  useLayoutEffect(() => {
    const [host, box] = [picture.current, app.current];
    if (!held || !host || !box) return setMarks([]);
    const place = () => {
      const [from, frame] = [host.getBoundingClientRect(), box.getBoundingClientRect()];
      const rect = new DOMRect(frame.x - from.x, frame.y - from.y, frame.width, frame.height);
      const pose = poseOf(
        ringRound(rect, { width: window.innerWidth, height: window.innerHeight }),
      );
      setMarks(STEP_ANGLES.map((angle) => onRing(pose, angle)));
    };
    place();
    const size = new ResizeObserver(place);
    size.observe(host);
    size.observe(box);
    return () => size.disconnect();
  }, [held]);

  return (
    <section className="loop">
      <div id="self-evolution" className="section-anchor" />
      <div id="rsi" className="section-anchor" />
      <div ref={track} id="rsi-loop" className="loop-track" data-held={held} data-loop-track>
        <div className="loop-held">
          <div className="loop-head" data-quiet>
            <FocusHeading point={T.title} rest={T.lead} className="look-title loop-heading" />
          </div>
          <div ref={picture} className="loop-picture" data-step={at}>
            {!phone && (
              <StepFilm
                ref={app}
                film={film}
                alt={T.demo.picture}
                step={at}
                held={held}
                still={still}
                onStep={played}
                mark={marks[at]}
              />
            )}
            <ol ref={list} className="loop-steps" data-placed={marks.length > 0}>
              {LOOP_STEPS.map((id, i) => (
                <li
                  key={id}
                  data-state={i < at ? "done" : i === at ? "now" : "ahead"}
                  aria-current={i === at ? "step" : undefined}
                  style={
                    marks[i] &&
                    ({ "--x": `${marks[i].x}px`, "--y": `${marks[i].y}px` } as CSSProperties)
                  }
                >
                  <i aria-hidden="true" />
                  <strong>{T.steps[id].name}</strong>
                  <span>{T.steps[id].note}</span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
      <dl className="loop-modes">
        {[T.explore, T.evolve].map(({ name, desc }) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{desc}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
