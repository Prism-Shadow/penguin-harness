/**
 * Hero section for `/rsi-api`: 5:7 split matching `AmspHero`, with the `RsiApiMark` badge,
 * headline, subline, AMSP lineage link via React Router, two CTAs (`#contract` + prompt copy),
 * and the live `RsiLoopPlayer` on the right.
 */
import { Link } from "react-router";
import { ArrowRightIcon } from "@prismshadow/penguin-ui/site";
import { S } from "../../lib/strings";
import { RsiApiMark } from "../../components/rsi-api-mark";
import { CopyRsiPromptButton } from "../../components/copy-rsi-prompt-button";
import { RsiLoopPlayer } from "../../components/rsi-loop-player";

export function RsiApiHero() {
  const R = S.rsiApi;
  return (
    <section className="relative overflow-hidden">
      <div className="relative mx-auto grid max-w-7xl grid-cols-1 items-center gap-10 px-4 py-14 sm:px-6 sm:py-16 lg:min-h-[calc(100svh-8rem)] lg:py-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="min-w-0">
          <p className="anim-rise flex items-center gap-3">
            <RsiApiMark className="h-10 w-10 shrink-0" />
            <span className="text-xl font-semibold tracking-tight sm:text-2xl">{R.markName}</span>
          </p>

          <h1
            className="anim-rise mt-8 text-4xl leading-tight font-semibold tracking-tight text-balance break-keep [overflow-wrap:break-word] sm:text-5xl"
            style={{ animationDelay: "60ms" }}
          >
            {R.headline}
          </h1>
          <p
            className="anim-rise mt-5 max-w-[54ch] text-base leading-7 text-pretty text-gray-600 sm:text-xl sm:leading-7 dark:text-gray-300"
            style={{ animationDelay: "120ms" }}
          >
            {R.subline}
          </p>
          <p
            className="anim-rise mt-3 text-sm leading-6 text-gray-500 dark:text-gray-400"
            style={{ animationDelay: "150ms" }}
          >
            {R.lineage.lead}
            <Link
              to="/amsp"
              className="font-medium text-gray-700 underline decoration-gray-300 underline-offset-4 transition-colors hover:text-gray-950 dark:text-gray-300 dark:decoration-gray-600 dark:hover:text-white"
            >
              {R.lineage.link}
            </Link>
            {R.lineage.tail}
          </p>

          <div
            className="anim-rise mt-8 flex flex-wrap items-center gap-3"
            style={{ animationDelay: "180ms" }}
          >
            <a
              href="#contract"
              className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-gray-900 px-5 text-sm font-medium whitespace-nowrap text-white shadow-sm transition-colors hover:bg-gray-700 dark:bg-gray-100 dark:text-gray-900 dark:hover:bg-white"
            >
              {R.browseContract}
              <ArrowRightIcon className="h-4 w-4" />
            </a>
            <CopyRsiPromptButton />
          </div>
        </div>

        <div className="anim-rise min-w-0" style={{ animationDelay: "120ms" }}>
          <RsiLoopPlayer />
        </div>
      </div>
    </section>
  );
}
