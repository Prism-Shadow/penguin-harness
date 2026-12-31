/**
 * What "open" means here, as three facts side by side: the code, the data and the cost. Each links
 * to where it can be checked; the costs are measured, and the post behind the link shows both
 * suites in full.
 */
import type { ReactNode } from "react";
import { Link } from "react-router";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { S } from "../lib/strings";
import { COST_RESULTS_PATHS, DOCS_URL, LICENSE_URL } from "../lib/links";
import { Section } from "../components/section";

/** What the 15 data-analysis tasks cost in all, each product on its usual model. */
const SUITE_COST = { penguin: "$0.55", codex: "$19.41", claude: "$38.48" };

const LINK =
  "mt-auto w-fit pt-4 text-sm font-medium text-brand-700 hover:text-brand-600 dark:text-brand-300 dark:hover:text-brand-200";

function Fact({ name, desc, children }: { name: string; desc: string; children: ReactNode }) {
  return (
    <li className="flex flex-col border-t border-gray-200 pt-5 dark:border-gray-800">
      <h3 className="text-lg leading-snug font-semibold tracking-tight">{name}</h3>
      <p className="mt-2 text-base leading-7 text-pretty text-gray-600 dark:text-gray-400">
        {desc}
      </p>
      {children}
    </li>
  );
}

export function Open() {
  const T = S.open;
  const { locale } = useSiteLocale();
  return (
    <Section id="open" aliases={["benchmark", "compare"]} title={T.title}>
      <ul className="grid gap-x-10 gap-y-10 md:grid-cols-3">
        <Fact name={T.code.name} desc={T.code.desc}>
          <a href={LICENSE_URL} target="_blank" rel="noreferrer" className={LINK}>
            {T.code.link}
          </a>
        </Fact>
        <Fact name={T.data.name} desc={T.data.desc}>
          <a href={`${DOCS_URL}configuration`} className={LINK}>
            {T.data.link}
          </a>
        </Fact>
        <Fact
          name={T.cost.name}
          desc={T.cost.desc(SUITE_COST.penguin, SUITE_COST.codex, SUITE_COST.claude)}
        >
          <Link to={COST_RESULTS_PATHS[locale]} className={LINK}>
            {T.cost.link}
          </Link>
        </Fact>
      </ul>
    </Section>
  );
}
