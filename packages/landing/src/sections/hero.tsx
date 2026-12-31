/**
 * The headline, the two ways to install, and the product at work. The copy is short so that the
 * window already stands in the first screen.
 */
import { Link } from "react-router";
import { S } from "../lib/strings";
import { RELEASE_VERSION } from "../lib/version";
import { AirplaneIcon, DownloadIcon, TerminalIcon } from "../components/icons";
import { LiveAppFrame } from "../components/live-app-frame";
import { useVisibleActivity } from "../lib/visible-activity";

/**
 * The headline's emphasized phrase: two words in the moving ink and one plane that draws a single
 * trail under them both. The phrase never wraps, so the trail stays under its own words.
 */
function HeroPhrase({ first, joiner, second }: { first: string; joiner: string; second: string }) {
  return (
    <span className="hero-phrase">
      <span className="hero-ink">{first}</span>
      {joiner}
      <span className="hero-ink">{second}</span>
      <span className="hero-trace" aria-hidden="true">
        <span className="hero-flight">
          <span className="hero-trail" />
          <AirplaneIcon className="hero-plane" />
        </span>
      </span>
    </span>
  );
}

export function Hero() {
  const headline = S.hero.positioning;
  const { ref: motion, active } = useVisibleActivity<HTMLHeadingElement>();
  return (
    <section className="relative overflow-hidden">
      <div className="hero-dots pointer-events-none absolute inset-0" aria-hidden="true" />
      <div className="relative mx-auto max-w-6xl px-4 pt-8 pb-12 text-center sm:px-6 sm:pt-14 sm:pb-14">
        <h1
          ref={motion}
          id="home-top"
          tabIndex={-1}
          className={`hero-positioning anim-rise mx-auto font-semibold tracking-[-0.035em] text-balance break-keep [overflow-wrap:break-word] ${active ? "" : "hero-motion-paused"}`}
        >
          {headline.lead && (
            <>
              <span className="hero-positioning-clause">{headline.lead}</span>
              <wbr />
            </>
          )}
          <span className="hero-positioning-clause">
            <span className="whitespace-nowrap">
              <HeroPhrase
                first={headline.first}
                joiner={headline.joiner}
                second={headline.second}
              />
              {headline.secondTail}
            </span>{" "}
            {headline.tail}
          </span>
        </h1>

        <p
          className="hero-automation anim-rise mt-3 leading-6 text-balance break-keep text-gray-600 [overflow-wrap:break-word] sm:leading-8 dark:text-gray-300"
          style={{ animationDelay: "50ms" }}
        >
          {S.hero.tagline}
        </p>

        <div
          className="anim-rise mt-5 flex flex-wrap items-center justify-center gap-3"
          style={{ animationDelay: "100ms" }}
        >
          <Link
            to="/download"
            className="inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-gray-900 px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-gray-700 dark:bg-gray-100 dark:text-gray-900 dark:hover:bg-white"
          >
            <DownloadIcon className="h-4 w-4" />
            <span>{S.hero.downloadCta}</span>
            <span className="text-xs font-medium text-gray-400 tabular-nums dark:text-gray-600">
              {RELEASE_VERSION}
            </span>
          </Link>
          <Link
            to="/download#cli"
            className="inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-gray-200 bg-white px-5 text-sm font-semibold text-gray-900 shadow-sm transition-colors hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:hover:bg-gray-800"
          >
            <TerminalIcon className="h-4 w-4" />
            {S.hero.cliInstall}
          </Link>
        </div>

        <LiveAppFrame
          surface="chat-new"
          autoplay="evolution"
          title={S.live.evolutionFrame}
          className="anim-rise mx-auto mt-8 max-w-6xl text-left sm:mt-12"
        />
      </div>
    </section>
  );
}
