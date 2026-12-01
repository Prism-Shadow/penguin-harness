/**
 * `#read-on` section for `/rsi-api`: five ruled rows mirroring `AmspLinks`, pointing to
 * `rfcs/PRFC-0028-rsi-api.md`, `/amsp`, `/rfcs/PRFC-0018`, `/rfcs/PRFC-0019`, and the repository.
 */
import { Link } from "react-router";
import { ArrowRightIcon, ExternalLinkIcon } from "@prismshadow/penguin-ui/site";
import { S } from "../../lib/strings";
import { REPO_URL, RSI_API_SPEC_URL } from "../../lib/links";
import { Section } from "../../components/section";
import { ExternalLink, ExternalLinkScope } from "../../components/external-link";

const ITEMS = [
  { key: "spec", href: RSI_API_SPEC_URL, external: true },
  { key: "amsp", href: "/amsp", external: false },
  { key: "prfc18", href: "/rfcs/PRFC-0018", external: false },
  { key: "prfc19", href: "/rfcs/PRFC-0019", external: false },
  { key: "repo", href: REPO_URL, external: true },
] as const;

const ROW =
  "flex items-baseline gap-4 py-3 text-sm leading-6 transition-colors hover:text-gray-950 dark:hover:text-white";

export function RsiApiLinks() {
  const L = S.rsiApi.links;
  return (
    <Section id="read-on" title={L.title}>
      <ExternalLinkScope>
        <ul className="mx-auto max-w-3xl divide-y divide-gray-200 border-y border-gray-200 dark:divide-gray-800 dark:border-gray-800">
          {ITEMS.map((item) => {
            const words = L.items[item.key];
            const content = (
              <>
                <span className="shrink-0 font-semibold text-gray-900 dark:text-gray-100">
                  {words.name}
                </span>
                <span className="min-w-0 flex-1 text-gray-500 sm:truncate dark:text-gray-400">
                  {words.text}
                </span>
                {item.external ? (
                  <ExternalLinkIcon className="h-3.5 w-3.5 shrink-0 text-gray-400 dark:text-gray-500" />
                ) : (
                  <ArrowRightIcon className="h-4 w-4 shrink-0 self-center text-gray-400 dark:text-gray-500" />
                )}
              </>
            );
            return (
              <li key={item.key}>
                {item.external ? (
                  <ExternalLink href={item.href} className={ROW}>
                    {content}
                  </ExternalLink>
                ) : (
                  <Link to={item.href} className={ROW}>
                    {content}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      </ExternalLinkScope>
    </Section>
  );
}
