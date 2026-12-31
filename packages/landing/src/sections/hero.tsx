/** The product brand, the headline, the two ways to install, and the live app. */
import { useState } from "react";
import { Link } from "react-router";
import { S } from "../lib/strings";
import { RELEASE_VERSION } from "../lib/version";
import { AirplaneIcon, DownloadIcon, TerminalIcon } from "../components/icons";
import { ExternalLink, ExternalLinkScope } from "../components/external-link";
import { LiveAppFrame } from "../components/live-app-frame";
import { useVisibleActivity } from "../lib/visible-activity";
import logoOnLight from "../../../../assets/logo/penguinharness-icon-on-light.svg";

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

/** The link and its reserved bounds are available while the external artwork loads. */
function ListingBadge({
  href,
  src,
  name,
  label,
}: {
  href: string;
  src: string;
  name: string;
  label: string;
}) {
  const [ready, setReady] = useState(false);
  return (
    <ExternalLink
      href={href}
      aria-label={label}
      className="flex min-h-11 min-w-0 flex-1 items-center justify-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <span className="relative block aspect-[250/54] w-full">
        {!ready && (
          <span
            aria-hidden="true"
            className="absolute inset-0 flex items-center justify-center rounded-md border border-gray-300 bg-white text-sm font-semibold text-gray-800 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100"
          >
            {name}
          </span>
        )}
        <img
          alt=""
          width="250"
          height="54"
          src={src}
          onLoad={() => setReady(true)}
          onError={() => setReady(false)}
          className={`absolute inset-0 h-full w-full object-contain ${ready ? "visible" : "invisible"}`}
        />
      </span>
    </ExternalLink>
  );
}

export function Hero() {
  const headline = S.hero.positioning;
  const { ref: motion, active } = useVisibleActivity<HTMLParagraphElement>();
  return (
    <section className="relative overflow-hidden">
      <div className="hero-dots pointer-events-none absolute inset-0" aria-hidden="true" />
      <div className="relative mx-auto max-w-6xl px-4 pt-12 pb-12 text-center sm:px-6 sm:pt-24 sm:pb-14">
        <h1
          id="home-top"
          tabIndex={-1}
          className="anim-rise flex items-center justify-center gap-2.5 sm:gap-3.5"
        >
          <img src={logoOnLight} alt="" className="site-ui-mark-light h-12 w-12 sm:h-16 sm:w-16" />
          <img
            src={`${import.meta.env.BASE_URL}penguin-logo.svg`}
            alt=""
            className="site-ui-mark-dark h-12 w-12 sm:h-16 sm:w-16"
          />
          <span className="site-ui-brand-name text-3xl sm:text-4xl">{S.siteName}</span>
        </h1>

        <p
          ref={motion}
          className={`hero-positioning anim-rise mx-auto mt-6 font-semibold tracking-[-0.035em] text-balance break-keep [overflow-wrap:break-word] ${active ? "" : "hero-motion-paused"}`}
          style={{ animationDelay: "70ms" }}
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
        </p>

        <p
          className="hero-automation anim-rise mt-5 leading-6 text-balance break-keep text-gray-600 [overflow-wrap:break-word] sm:leading-8 dark:text-gray-300"
          style={{ animationDelay: "120ms" }}
        >
          {S.hero.tagline}
        </p>

        <div
          className="anim-rise mt-7 flex flex-wrap items-center justify-center gap-3"
          style={{ animationDelay: "170ms" }}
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

        <ExternalLinkScope>
          <div
            className="anim-rise mx-auto mt-4 flex max-w-[360px] items-center justify-center gap-2"
            style={{ animationDelay: "210ms" }}
          >
            <ListingBadge
              href="https://www.producthunt.com/products/penguinharness"
              src="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1202577&theme=light&t=1784804711946"
              name="Product Hunt"
              label={S.hero.productHuntBadge}
            />
            <ListingBadge
              href="https://watcha.cn/products/penguinharness"
              src="https://watcha.cn/api/v2/products/penguinharness/badge?style=1&dark=false"
              name={S.hero.watcha}
              label={S.hero.watchaBadge}
            />
          </div>
        </ExternalLinkScope>

        <LiveAppFrame
          surface="chat-new"
          autoplay="evolution"
          title={S.live.evolutionFrame}
          className="anim-rise mx-auto mt-14 max-w-6xl text-left sm:mt-16"
        />
      </div>
    </section>
  );
}
