/**
 * What the platform is, open RSI infrastructure, and why: a conviction of ours in the subtitle, and
 * under it four facts, each with a link to where a reader can check it.
 */
import { S } from "../lib/strings";
import { DOCS_URL, LICENSE_URL } from "../lib/links";
import { Section } from "../components/section";
import { ArrowRightIcon } from "../components/icons";

const REASONS = [
  { id: "code", href: LICENSE_URL },
  { id: "models", href: `${DOCS_URL}models` },
  { id: "plugins", href: `${DOCS_URL}plugins` },
  { id: "data", href: `${DOCS_URL}configuration` },
] as const;

export function Open() {
  const T = S.open;
  return (
    <Section id="open" eyebrow={T.eyebrow} title={T.title} subtitle={T.subtitle}>
      <ul className="mx-auto grid max-w-4xl gap-x-12 gap-y-10 sm:grid-cols-2">
        {REASONS.map(({ id, href }) => {
          const reason = T.reasons[id];
          return (
            <li
              key={id}
              className="flex flex-col border-t border-gray-200 pt-5 dark:border-gray-800"
            >
              <h3 className="text-lg leading-snug font-semibold tracking-tight">{reason.title}</h3>
              <p className="mt-2 text-base leading-7 text-pretty text-gray-600 dark:text-gray-400">
                {reason.desc}
              </p>
              <a
                href={href}
                className="mt-auto inline-flex w-fit items-center gap-1.5 pt-3 text-sm font-medium text-brand-700 hover:text-brand-600 dark:text-brand-300 dark:hover:text-brand-200"
              >
                {reason.link}
                <ArrowRightIcon className="h-4 w-4" />
              </a>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
