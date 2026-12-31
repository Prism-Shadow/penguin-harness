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
import { numbersStrings } from "./strings";
import { useLiveStars } from "./use-live-stars";

const LINK =
  "underline-offset-4 decoration-gray-300 transition-colors hover:text-gray-950 hover:underline dark:decoration-gray-600 dark:hover:text-white";

function Entry({ figure, children }: { figure: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-4 sm:px-8">
      <dt className="mt-1.5 text-sm leading-5 whitespace-nowrap text-gray-600 dark:text-gray-400">
        {children}
      </dt>
      <dd className="order-first text-2xl leading-7 font-semibold tracking-tight tabular-nums sm:text-3xl sm:leading-8">
        {figure}
      </dd>
    </div>
  );
}

export function Numbers({ className = "" }: { className?: string }) {
  const { locale } = useSiteLocale();
  const s = numbersStrings(locale);
  const stars = useLiveStars(built.stars);
  const count = (figure: number) => figure.toLocaleString("en-US");
  const outside = (href: string, label: string, note?: string) => (
    <a href={href} target="_blank" rel="noreferrer" title={note} className={LINK}>
      {label}
    </a>
  );
  return (
    <dl
      aria-label={s.region}
      className={`mx-auto grid w-fit grid-cols-2 gap-y-4 divide-gray-200 sm:flex sm:divide-x dark:divide-gray-800 ${className}`}
    >
      <Entry figure={count(built.downloads)}>
        {outside(RELEASES_URL, s.downloads, s.downloadsNote)}
      </Entry>
      <Entry figure={count(built.plugins)}>
        <Link to="/plugins" className={LINK}>
          {s.plugins}
        </Link>
      </Entry>
      <Entry figure="1000+">
        {outside(`${MMSP_URL}${locale === "zh" ? "zh/" : ""}models/`, s.models)}
      </Entry>
      <Entry figure={count(stars)}>{outside(REPO_URL, s.stars)}</Entry>
    </dl>
  );
}
