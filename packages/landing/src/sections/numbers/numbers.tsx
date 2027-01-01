/**
 * The figures of the first screen, one row of them (two by two on a phone): downloads, plugins,
 * models and stars. Each links to where it can be checked, and is a count nobody estimated: how
 * many people use the app is not known, so the page does not say.
 */
import type { ReactNode } from "react";
import { Link } from "react-router";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { figures as built } from "virtual:penguin-figures";
import { MMSP_URL, RELEASES_URL, REPO_URL } from "../../lib/links";
import { readingAt } from "./count";
import type { Figure } from "./count";
import { numbersStrings } from "./strings";
import { useCountUp } from "./use-count-up";
import { useLiveStars } from "./use-live-stars";

const LINK =
  "underline-offset-4 decoration-gray-300 transition-colors hover:text-gray-950 hover:underline dark:decoration-gray-600 dark:hover:text-white";

/** The final reading holds the width while the count runs, and is what is read aloud. */
function Reading({ figure }: { figure: Figure }) {
  const reading = readingAt(figure, 1);
  return (
    <span className="inline-grid">
      <span className="col-start-1 row-start-1 opacity-0">{reading}</span>
      <span data-count aria-hidden="true" className="col-start-1 row-start-1">
        {reading}
      </span>
    </span>
  );
}

function Entry({ figure, children }: { figure: Figure; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-4 sm:px-8">
      <dt className="mt-1.5 text-sm leading-5 whitespace-nowrap text-gray-600 dark:text-gray-400">
        {children}
      </dt>
      <dd className="order-first text-2xl leading-7 font-semibold tracking-tight tabular-nums sm:text-3xl sm:leading-8">
        <Reading figure={figure} />
      </dd>
    </div>
  );
}

export function Numbers({ className = "" }: { className?: string }) {
  const { locale } = useSiteLocale();
  const s = numbersStrings(locale);
  const stars = useLiveStars(built.stars);
  const downloads: Figure = { to: built.downloads };
  const plugins: Figure = { to: built.plugins };
  const models: Figure = { to: 1000, atLeast: true };
  const starred: Figure = { to: stars };
  const ref = useCountUp<HTMLDListElement>([downloads, plugins, models, starred]);
  const outside = (href: string, label: string, note?: string) => (
    <a href={href} target="_blank" rel="noreferrer" title={note} className={LINK}>
      {label}
    </a>
  );
  return (
    <dl
      ref={ref}
      aria-label={s.region}
      className={`mx-auto grid w-fit grid-cols-2 gap-y-4 divide-gray-200 sm:flex sm:divide-x dark:divide-gray-800 ${className}`}
    >
      <Entry figure={downloads}>{outside(RELEASES_URL, s.downloads, s.downloadsNote)}</Entry>
      <Entry figure={plugins}>
        <Link to="/plugins" className={LINK}>
          {s.plugins}
        </Link>
      </Entry>
      <Entry figure={models}>
        {outside(`${MMSP_URL}${locale === "zh" ? "zh/" : ""}models/`, s.models)}
      </Entry>
      <Entry figure={starred}>{outside(REPO_URL, s.stars)}</Entry>
    </dl>
  );
}
