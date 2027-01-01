/**
 * The first screen: the headline, the two ways to install, the figures and the vendors under them,
 * and the app itself at work, inside the ring its work lights up. The loading picture goes when the
 * words and the app's first picture can be shown together.
 */
import { useEffect, useMemo, useRef } from "react";
import { Link } from "react-router";
import { useSiteLocale, useSiteTheme } from "@prismshadow/penguin-ui/site";
import { S } from "../../lib/strings";
import { RELEASE_VERSION } from "../../lib/version";
import { DownloadIcon, TerminalIcon } from "../../components/icons";
import { leaveBoot } from "../../lib/boot";
import { useMedia } from "../../lib/use-media";
import { gallerySurfaceUrl } from "../../lib/live-frame";
import { Phrases } from "../../components/phrases";
import { ListingBadges } from "../../components/listing-badges";
import { ModelRow } from "../model-row/model-row";
import { Numbers } from "../numbers/numbers";
import { AppFilm } from "./app-film";
import { openingFilm } from "./films";
import { useStage } from "./stage";
import { useOpeningWords } from "./strings";

/** The longest the page waits for its first picture; its place is then held by a calm pane. */
const PATIENCE_MS = 2500;

export function Opening() {
  const { locale } = useSiteLocale();
  const copy = useOpeningWords();
  const stage = useStage();
  const phone = useMedia("(max-width: 767px)");
  const { dark } = useSiteTheme();
  const film = useMemo(
    () => openingFilm(phone ? "phone" : "opening", locale, dark ? "dark" : "light"),
    [phone, locale, dark],
  );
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
  useEffect(() => {
    const late = window.setTimeout(leaveBoot, PATIENCE_MS);
    const picture = app.current?.querySelector("img");
    // Two frames: the brand's letters are asked for only once they have been laid out.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        void Promise.allSettled([document.fonts.ready, picture?.decode()]).then(leaveBoot);
      }),
    );
    return () => window.clearTimeout(late);
  }, []);
  return (
    <section className="opening">
      <div className="opening-words">
        <div data-quiet className="mx-auto w-fit max-w-full">
          <p className="opening-name">
            <img src={`${import.meta.env.BASE_URL}penguin-logo.svg`} alt="" />
            <span className="site-ui-brand-name">PenguinHarness</span>
          </p>
          <h1 id="home-top" lang={locale} tabIndex={-1}>
            {S.hero.positioning.split(/(self-host\w+)/i).map((part) =>
              /^self-host/i.test(part) ? (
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
          <p className="opening-line">
            <Phrases>{S.hero.tagline}</Phrases>
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3 md:mt-6">
            <Link to="/download" className="stage-button" data-main>
              <DownloadIcon className="h-4 w-4" />
              {S.hero.downloadCta}
              <span className="stage-button-note">{RELEASE_VERSION}</span>
            </Link>
            <Link to="/download#cli" className="stage-button look-lens">
              <TerminalIcon className="h-4 w-4" />
              {S.hero.cliInstall}
            </Link>
            <ListingBadges className="opening-badges" />
          </div>
          <Numbers className="mt-6" />
          <ModelRow className="opening-models" />
        </div>
      </div>
      <div className="opening-window">
        <AppFilm ref={app} key={film.still} film={film} once={phone} alt={copy.picture} />
        <p className="app-film-note">
          <a data-quiet href={gallerySurfaceUrl("chat-new", locale, true)}>
            {copy.live}
          </a>
        </p>
      </div>
    </section>
  );
}
