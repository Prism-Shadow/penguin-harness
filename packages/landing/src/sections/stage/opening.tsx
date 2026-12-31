/**
 * The first screen: the headline, the two ways to install, the figures under them, the facts and
 * the vendors in one row, and the app itself at work, inside the ring its work lights up.
 */
import { useEffect, useRef } from "react";
import type { CSSProperties } from "react";
import { Link } from "react-router";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { S } from "../../lib/strings";
import { RELEASE_VERSION } from "../../lib/version";
import { DownloadIcon, TerminalIcon } from "../../components/icons";
import { useMedia } from "../../lib/use-media";
import { gallerySurfaceUrl } from "../../lib/live-frame";
import { ListingBadges } from "../../components/listing-badges";
import { HeroFacts } from "../hero-facts/hero-facts";
import { Numbers } from "../numbers/numbers";
import { AppFilm } from "./app-film";
import { OPENING_FILM, OPENING_FILM_PHONE } from "./films";
import { useStage } from "./stage";
import { useOpeningWords } from "./strings";

/** The place of a part in the order it comes in. */
const IN = [0, 1, 2, 3, 4, 5].map((place) => ({ "--in": place }) as CSSProperties);

export function Opening() {
  const { locale } = useSiteLocale();
  const copy = useOpeningWords();
  const stage = useStage();
  const phone = useMedia("(max-width: 767px)");
  const film = (phone ? OPENING_FILM_PHONE : OPENING_FILM)[locale];
  const app = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!stage || !app.current) return;
    stage.stations.set("hero", {
      window: app.current,
      stance: ({ x, y, width, height }, view) => {
        if (view.width >= 768)
          return {
            x: x + width / 2,
            y: y + height * 0.1,
            radius: width * 0.66,
            spread: 0.42,
            open: 0,
            turn: 0,
            lean: 1.0,
            roll: -0.34,
          };
        // On a phone it is a horizon: the far side of the ring shines just above the app.
        return {
          x: x + width / 2,
          y: y + width * 0.4,
          radius: width * 1.05,
          spread: 0.4,
          open: 0,
          turn: 1.32,
          lean: 1.03,
          roll: -0.1,
        };
      },
    });
    stage.redraw();
    return () => void stage.stations.delete("hero");
  }, [stage, film]);
  return (
    <section className="opening">
      <div className="opening-words">
        <div data-quiet className="mx-auto w-fit max-w-full">
          <p className="opening-name" data-in style={IN[0]}>
            <img src={`${import.meta.env.BASE_URL}penguin-logo.svg`} alt="" />
            <span className="site-ui-brand-name">PenguinHarness</span>
          </p>
          <h1 id="home-top" lang={locale} tabIndex={-1} data-in style={IN[1]}>
            {S.hero.positioning.split(/(self-hosted)/).map((part) =>
              part === "self-hosted" ? (
                <span key={part} className="whitespace-nowrap">
                  {part}
                </span>
              ) : (
                part
              ),
            )}
          </h1>
        </div>
        <div data-quiet className="mx-auto w-fit max-w-full">
          <p className="opening-line" data-in style={IN[2]}>
            {S.hero.tagline}
          </p>
          <div
            data-in
            style={IN[3]}
            className="mt-5 flex flex-wrap items-center justify-center gap-3 md:mt-6"
          >
            <Link to="/download" className="stage-button" data-main>
              <DownloadIcon className="h-4 w-4" />
              {S.hero.downloadCta}
              <span className="stage-button-note">{RELEASE_VERSION}</span>
            </Link>
            <Link to="/download#cli" className="stage-button look-lens">
              <TerminalIcon className="h-4 w-4" />
              {S.hero.cliInstall}
            </Link>
            <ListingBadges dark className="opening-badges" />
          </div>
          <div data-in style={IN[4]}>
            <Numbers className="mt-6" />
          </div>
        </div>
      </div>
      <div className="opening-window">
        <div data-in style={IN[5]}>
          <HeroFacts className="opening-facts" />
        </div>
        <AppFilm ref={app} key={film.still} film={film} once={phone} alt={copy.picture} />
        <p className="app-film-note">
          <span>{copy.demo}</span>
          <a data-quiet href={gallerySurfaceUrl("chat-new", locale, true)}>
            {copy.live}
          </a>
        </p>
      </div>
    </section>
  );
}
