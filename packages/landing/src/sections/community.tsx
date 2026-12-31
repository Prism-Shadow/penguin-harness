/** The last section: where to talk, follow and contribute, and the two listings of the product. */
import { S } from "../lib/strings";
import { DISCORD_URL, REPO_URL, WECHAT_GROUP_URL, X_URL } from "../lib/links";
import { ArrowUpRightIcon } from "../components/icons";
import { ListingBadges } from "../components/listing-badges";
import { Section } from "../components/section";

const HREFS = {
  discord: DISCORD_URL,
  x: X_URL,
  wechat: WECHAT_GROUP_URL,
  github: REPO_URL,
} as const;

export function Community() {
  const T = S.community;
  return (
    <Section id="community" title={T.title} lead={T.lead}>
      <ul className="grid border-t border-gray-200 sm:grid-cols-2 lg:grid-cols-4 dark:border-gray-800">
        {(Object.keys(HREFS) as (keyof typeof HREFS)[]).map((key) => (
          <li key={key} className="border-b border-gray-200 dark:border-gray-800">
            <a
              href={HREFS[key]}
              target="_blank"
              rel="noreferrer"
              className="group flex min-h-11 flex-col gap-1 py-4 pr-6 sm:py-6"
            >
              <span className="flex items-center gap-1.5 text-base font-semibold tracking-tight">
                {T.items[key].name}
                <ArrowUpRightIcon className="h-4 w-4 text-gray-400 transition-colors group-hover:text-brand-600 dark:group-hover:text-brand-300" />
              </span>
              <span className="text-sm leading-6 text-gray-600 dark:text-gray-400">
                {T.items[key].desc}
              </span>
            </a>
          </li>
        ))}
      </ul>
      <ListingBadges className="mx-auto mt-10 max-w-[360px] sm:mx-0" />
    </Section>
  );
}
