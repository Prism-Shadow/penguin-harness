/**
 * The RSI Loop, told by one job: a support bot's first answer is wrong, it is scored, a lesson is
 * written down, a new customer gets the right answer, and only then the bot becomes v2. The cards
 * stand on the ice, and the penguin flies its orbit round them.
 *
 * On a screen with room the picture stays while the scroll takes the job round. The scroll itself
 * is the browser's. Everywhere else, and under reduced motion, the finished picture stands still
 * in the page like any other: every word is in it from the start.
 */
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { SiteGlyph } from "@prismshadow/penguin-ui/site";
import { S } from "../../lib/strings";
import {
  ALL_BEATS,
  beatsAt,
  staged as stagedAt,
  stopAt,
  stopOf,
  STOPS,
} from "../../lib/loop-story";
import { FocusHeading, useSectionProgress } from "../../lib/flight";
import { useVisibleActivity } from "../../lib/visible-activity";
import { useMedia } from "../../lib/use-media";
import { EvolveIcon, ExploreIcon } from "../../components/icons";
import { Cards } from "./cards";
import { Orbit } from "./orbit";
import type { OrbitHandle } from "./orbit";
import { Polar } from "./polar";
import { useBeats } from "./use-beats";
import "./rsi-loop.css";

/** Room for the whole picture under the navigation bar, at a size that reads well. */
const STAGE =
  "(min-width: 1024px) and (min-height: 700px) and (prefers-reduced-motion: no-preference)";

/** The navigation bar the stage stands under. */
const NAV = 57;

const STEPS = ["try", "score", "improve", "retest", "better"] as const;

/** A mode of the app: what it does, and what of it one sees there. */
function Mode({ name, desc, children }: { name: string; desc: string; children: ReactNode }) {
  return (
    <div className="mode">
      <div>
        <h3>{name}</h3>
        <p>{desc}</p>
      </div>
      <div className="mode-shot pw-scope" aria-hidden="true">
        {children}
      </div>
    </div>
  );
}

export function RsiLoop() {
  const T = S.rsiLoop;
  const staged = useMedia(STAGE);
  const orbit = useRef<OrbitHandle>(null);
  const [scrolled, setBeats] = useState(0);
  const { ref: panel, active: seen } = useVisibleActivity<HTMLDivElement>();
  const timed = useBeats(!staged);
  const beats = staged ? scrolled : timed.beats;
  const [stop, setStop] = useState(-1);

  const track = useSectionProgress<HTMLDivElement>(
    (box, screen) => stagedAt(box, screen, NAV),
    (scroll) => {
      if (!staged) return;
      orbit.current?.pose(scroll);
      setBeats(beatsAt(scroll));
      setStop(stopAt(scroll));
    },
  );

  const at = beats === ALL_BEATS ? STOPS : staged ? stop : stopOf(beats);
  return (
    <section className="px-4 pt-16 pb-16 sm:px-6 sm:pt-20 sm:pb-24">
      <div id="rsi-loop" className="section-anchor mx-auto max-w-6xl">
        <div id="self-evolution" className="section-anchor" />
        <div id="rsi" className="section-anchor" />
        <div ref={track} className="loop-scroll" data-staged={staged}>
          <div className="loop-stage">
            <FocusHeading
              point={T.title}
              rest={T.lead}
              className="section-heading loop-title max-w-5xl"
            />
            <div ref={panel} className="loop-panel pw-scope" data-seen={seen}>
              <Polar />
              <ol className="loop-steps">
                {STEPS.map((id, i) => (
                  <li key={id} data-state={i < at ? "done" : i === at ? "now" : "ahead"}>
                    <i aria-hidden="true">
                      <b>{i + 1}</b>
                      <SiteGlyph name="check" width={14} height={14} strokeWidth={3} />
                    </i>
                    <strong>{T.steps[id].name}</strong>
                    <span>{T.steps[id].note}</span>
                  </li>
                ))}
              </ol>
              <div ref={timed.ref} className="loop-world">
                <Orbit handle={orbit} staged={staged}>
                  <Cards beats={beats} />
                </Orbit>
              </div>
            </div>
          </div>
        </div>
        <div className="loop-modes">
          <Mode name={T.explore.name} desc={T.explore.desc}>
            <p className="mode-line">
              <ExploreIcon className="h-4 w-4" />
              {T.explore.name}
            </p>
            <p className="mode-line">
              <SiteGlyph name="user" width={16} height={16} />
              {T.explore.habit}
            </p>
            <p className="mode-line">
              <SiteGlyph name="globe" width={16} height={16} />
              {T.explore.research}
            </p>
          </Mode>
          <Mode name={T.evolve.name} desc={T.evolve.desc}>
            <p className="mode-ask">{T.evolve.ask}</p>
            <p className="mode-bar">
              <SiteGlyph name="plus" width={16} height={16} />
              <span className="mode-chip">
                <EvolveIcon className="h-4 w-4" />
                {T.evolve.name}
              </span>
              <span className="mode-send">
                <SiteGlyph name="arrowUp" width={16} height={16} />
              </span>
            </p>
          </Mode>
        </div>
      </div>
    </section>
  );
}
