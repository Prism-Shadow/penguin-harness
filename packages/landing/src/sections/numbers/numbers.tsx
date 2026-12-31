/**
 * The figures under the product window: downloads large, and the plugins, models and stars beside
 * it. Each links to where it can be checked, and is a count nobody estimated: how many people use
 * the app is not known, so the page does not say.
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

function Entry({
  figure,
  label,
  note,
  lead = false,
}: {
  figure: Figure;
  label: ReactNode;
  note?: string;
  lead?: boolean;
}) {
  return (
    <div className={`flex flex-col ${lead ? "col-span-3 lg:col-span-1" : ""}`}>
      <dt
        className={`${lead ? "mt-3 lg:mt-5" : "mt-2 lg:mt-3"} text-sm leading-5 text-gray-600 sm:text-base sm:leading-6 dark:text-gray-400`}
      >
        {label}
        {note && <span className="block text-sm text-gray-500">{note}</span>}
      </dt>
      <dd
        className={`order-first leading-none font-semibold tracking-tight tabular-nums ${lead ? "text-6xl sm:text-7xl lg:text-8xl" : "text-2xl sm:text-4xl lg:text-5xl"}`}
      >
        <Reading figure={figure} />
      </dd>
    </div>
  );
}

export function Numbers() {
  const { locale } = useSiteLocale();
  const s = numbersStrings(locale);
  const stars = useLiveStars(built.stars);
  const downloads: Figure = { to: built.downloads };
  const plugins: Figure = { to: built.plugins };
  const models: Figure = { to: 1000, atLeast: true };
  const starred: Figure = { to: stars };
  const ref = useCountUp<HTMLDListElement>([downloads, plugins, models, starred]);
  const outside = (href: string, label: string) => (
    <a href={href} target="_blank" rel="noreferrer" className={LINK}>
      {label}
    </a>
  );
  return (
    <section aria-label={s.region} className="px-4 py-10 sm:px-6 sm:py-14">
      <dl
        ref={ref}
        className="mx-auto grid max-w-6xl grid-cols-3 gap-x-4 gap-y-8 lg:grid-cols-[2fr_1fr_1fr_1fr] lg:items-baseline lg:gap-x-10"
      >
        <Entry
          lead
          figure={downloads}
          label={outside(RELEASES_URL, s.downloads)}
          note={s.downloadsNote}
        />
        <Entry
          figure={plugins}
          label={
            <Link to="/plugins" className={LINK}>
              {s.plugins}
            </Link>
          }
        />
        <Entry
          figure={models}
          label={outside(`${MMSP_URL}${locale === "zh" ? "zh/" : ""}models/`, s.models)}
        />
        <Entry figure={starred} label={outside(REPO_URL, s.stars)} />
      </dl>
    </section>
  );
}
