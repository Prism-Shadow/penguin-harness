/**
 * Five things people hand to PenguinHarness, in a row of cards: what it is, and the real app doing
 * it, as a film. A film plays once when its card is in view, one at a time, and rests on what came
 * of it; the button stops it or plays it again. Reduced motion shows the last frame, and the
 * button still plays it. A phone gets the app's own phone layout.
 *
 * A further case is a scene in packages/ui-gallery/scripts/films/scenes and its words here.
 */
import { useCallback, useState } from "react";
import { SitePlaybackButton, useSiteLocale, useSiteTheme } from "@prismshadow/penguin-ui/site";
import { Card } from "../../components/card";
import { HomeSection } from "../../components/section";
import { Slider } from "../../components/slider/slider";
import { usePrefersReducedMotion } from "../../lib/reduced-motion";
import { useMedia } from "../../lib/use-media";
import { CaseFilm } from "./case-film";
import { takeOf } from "./films";
import type { CaseTake } from "./films";
import { useCasesCopy } from "./strings";
import { whoseTurn } from "./turn";
import type { CaseState } from "./turn";
import "./cases.css";

/** The scenes, in the order of the cards; the copy names each by the same id. */
export const CASES = ["raffle", "orders", "plates", "wiki", "approval"] as const;
type CaseId = (typeof CASES)[number];

/** What the script films (LAYOUTS in film.mjs), in the app's own px. */
const SIZES = {
  card: { width: 784, height: 560 },
  "phone-card": { width: 360, height: 699 },
};

export function Cases() {
  const copy = useCasesCopy();
  const { locale } = useSiteLocale();
  const { dark } = useSiteTheme();
  const still = usePrefersReducedMotion();
  const layout = useMedia("(max-width: 767px)") ? "phone-card" : "card";
  const [states, setStates] = useState<Partial<Record<CaseId, CaseState>>>({});
  const [started, setStarted] = useState<CaseId | null>(null);
  const films = Object.fromEntries(
    CASES.map((id) => [id, takeOf(`${id}-${layout}-${locale}-${dark ? "dark" : "light"}`)]),
  ) as Record<CaseId, CaseTake>;
  const filmed = CASES.filter((id) => films[id].sources.length > 0);
  const turn = whoseTurn(filmed, states, started, !still);

  const change = useCallback((id: CaseId, state: CaseState) => {
    setStates((now) => ({ ...now, [id]: { ...now[id], ...state } }));
  }, []);
  const rest = useCallback(
    (id: CaseId) => {
      change(id, { rested: true });
      setStarted((now) => (now === id ? null : now));
    },
    [change],
  );

  return (
    <HomeSection id="cases" title={copy.title}>
      <Slider label={copy.title} className="cases">
        {/* A case nobody has filmed yet has no card. */}
        {CASES.filter((id) => films[id].still).map((id) => {
          const film = films[id];
          return (
            <Card key={id} className="case">
              <div className="case-words">
                <div>
                  <h3>{copy[id].name}</h3>
                  <p>{copy[id].line}</p>
                </div>
                {film.sources.length > 0 && (
                  <SitePlaybackButton
                    paused={turn !== id}
                    onPausedChange={(paused) => (paused ? rest(id) : setStarted(id))}
                    labels={{
                      pause: `${copy.pause}${copy[id].name}`,
                      play: `${copy.play}${copy[id].name}`,
                    }}
                  />
                )}
              </div>
              <OneFilm
                // Another language, theme or layout is another film.
                key={film.name}
                id={id}
                film={film}
                size={SIZES[layout]}
                alt={copy[id].shows}
                playing={turn === id}
                // Without a film its last frame tells the case.
                rested={still || film.sources.length === 0 || states[id]?.rested === true}
                change={change}
                rest={rest}
              />
            </Card>
          );
        })}
      </Slider>
      <p className="cases-demo">{copy.demo}</p>
    </HomeSection>
  );
}

/** Ties a film's news to its case, with handlers that stay the same between two renders. */
function OneFilm({
  id,
  change,
  rest,
  ...film
}: {
  id: CaseId;
  change: (id: CaseId, state: CaseState) => void;
  rest: (id: CaseId) => void;
} & Omit<Parameters<typeof CaseFilm>[0], "onInView" | "onRest">) {
  const onInView = useCallback((inView: boolean) => change(id, { inView }), [change, id]);
  const onRest = useCallback(() => rest(id), [rest, id]);
  return <CaseFilm {...film} onInView={onInView} onRest={onRest} />;
}
