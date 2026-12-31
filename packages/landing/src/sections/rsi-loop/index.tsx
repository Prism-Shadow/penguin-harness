/**
 * The RSI Loop, told by one job. On the left the penguin's ring from the logo opens into the loop
 * and the penguin flies round it, from stop to stop; on the right the app shows what happens to
 * the job there: rules checked off and crossed, the lesson written down, the retest on new cases,
 * the new version.
 *
 * On a screen with room the picture stays while the scroll takes the job round. The scroll itself
 * is the browser's. Everywhere else, and under reduced motion, the finished picture stands still
 * in the page like any other: every word is in it from the start.
 */
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { S } from "../../lib/strings";
import { ALL_BEATS, beatsAt, staged as stagedAt, stopAt, STOPS } from "../../lib/loop-story";
import { FocusHeading, useSectionProgress } from "../../lib/flight";
import { useMedia } from "../../lib/use-media";
import { EvolveIcon, ExploreIcon } from "../../components/icons";
import { Ring } from "./ring";
import type { RingHandle } from "./ring";
import { JobWindow } from "./job-window";
import "./rsi-loop.css";

/** Room for the whole picture under the navigation bar; the least height is the picture's own. */
const STAGE =
  "(min-width: 1024px) and (min-height: 660px) and (prefers-reduced-motion: no-preference)";

/** The navigation bar the stage stands under. */
const NAV = 57;

function Mode({ icon, name, desc }: { icon: ReactNode; name: string; desc: string }) {
  return (
    <div>
      <h3 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
        <span className="text-brand-600 dark:text-brand-300">{icon}</span>
        {name}
      </h3>
      <p className="mt-1.5 text-base leading-6 text-pretty text-gray-600 dark:text-gray-400">
        {desc}
      </p>
    </div>
  );
}

export function RsiLoop() {
  const T = S.rsiLoop;
  const staged = useMedia(STAGE);
  const ring = useRef<RingHandle>(null);
  const [beats, setBeats] = useState(0);
  const [stop, setStop] = useState(-1);

  const track = useSectionProgress<HTMLDivElement>(
    (box, screen) => stagedAt(box, screen, NAV),
    (scroll) => {
      if (!staged) return;
      ring.current?.pose(scroll);
      setBeats(beatsAt(scroll));
      setStop(stopAt(scroll));
    },
  );

  const shown = staged ? beats : ALL_BEATS;
  return (
    <section className="px-4 pt-16 pb-16 sm:px-6 sm:pt-20 sm:pb-24">
      <div id="rsi-loop" className="section-anchor mx-auto max-w-6xl">
        <div id="self-evolution" className="section-anchor" />
        <div id="rsi" className="section-anchor" />
        <div ref={track} className="loop-scroll" data-staged={staged}>
          <div className="loop-stage">
            <div className="loop-side">
              <FocusHeading point={T.title} rest={T.lead} className="loop-title" />
              <Ring
                handle={ring}
                staged={staged}
                stop={staged ? stop : STOPS - 1}
                version={shown === ALL_BEATS ? 2 : 1}
              />
            </div>
            <JobWindow beats={shown} />
          </div>
        </div>
        <div className="loop-modes">
          <Mode
            icon={<ExploreIcon className="h-5 w-5" />}
            name={T.explore.name}
            desc={T.explore.desc}
          />
          <Mode
            icon={<EvolveIcon className="h-5 w-5" />}
            name={T.evolve.name}
            desc={T.evolve.desc}
          />
        </div>
      </div>
    </section>
  );
}
