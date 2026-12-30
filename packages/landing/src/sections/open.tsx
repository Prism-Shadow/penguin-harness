/**
 * What the platform is, open RSI infrastructure, and why: a conviction of ours in the subtitle, and
 * under it facts, each with a link to where a reader can check it. The models come first and wide,
 * because their point has two halves: each one adapted in depth, and none of them binding.
 */
import type { ReactNode } from "react";
import { S } from "../lib/strings";
import { DOCS_URL, LICENSE_URL } from "../lib/links";
import { Section } from "../components/section";
import { ArrowRightIcon, ModelProviderLogo } from "../components/icons";
import { SiteGlyph } from "@prismshadow/penguin-ui/site";

const REASONS = [
  { id: "plugins", href: `${DOCS_URL}plugins` },
  { id: "data", href: `${DOCS_URL}configuration` },
  { id: "code", href: LICENSE_URL },
] as const;

const HALVES = [
  { id: "adapted", href: `${DOCS_URL}models` },
  { id: "free", href: `${DOCS_URL}chat` },
] as const;

const RULE = "border-t border-gray-200 pt-5 dark:border-gray-800";
const TITLE = "text-lg leading-snug font-semibold tracking-tight";

function Fact({ desc, link, href }: { desc: string; link: string; href: string }) {
  return (
    <>
      <p className="mt-2 text-base leading-7 text-pretty text-gray-600 dark:text-gray-400">
        {desc}
      </p>
      <a
        href={href}
        className="mt-auto inline-flex w-fit items-center gap-1.5 pt-3 text-sm font-medium text-brand-700 hover:text-brand-600 dark:text-brand-300 dark:hover:text-brand-200"
      >
        {link}
        <ArrowRightIcon className="h-4 w-4" />
      </a>
    </>
  );
}

function Model({ mark, name }: { mark: ReactNode; name: string }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2 py-3 text-sm font-medium text-gray-700 sm:flex-row sm:justify-center sm:gap-2 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300">
      {mark}
      {name}
    </span>
  );
}

/**
 * One agent over the models it runs on in turn. The agent carries no version number: versions that
 * rose from model to model would claim gains nobody has measured.
 */
function OneAgent() {
  const T = S.open.models.picture;
  const next = <ArrowRightIcon className="h-4 w-4 shrink-0 text-gray-400 dark:text-gray-500" />;
  return (
    <figure role="img" aria-label={T.label} className="mt-6">
      <div aria-hidden="true">
        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 rounded-lg bg-brand-600 px-4 py-3 text-white dark:bg-brand-300 dark:text-gray-900">
          <span className="text-base font-semibold">{T.agent}</span>
          <span className="flex flex-wrap justify-center gap-x-4 text-sm">
            {T.files.map((file) => (
              <span key={file}>{file}</span>
            ))}
          </span>
        </div>
        <div className="mt-2 flex items-center gap-1.5 sm:gap-3">
          <Model
            mark={<ModelProviderLogo provider="deepseek" className="h-5 w-5" />}
            name="DeepSeek"
          />
          {next}
          <Model
            mark={<ModelProviderLogo provider="anthropic" className="h-5 w-5" />}
            name="Claude"
          />
          {next}
          <Model mark={<SiteGlyph name="monitor" className="h-5 w-5" />} name={T.local} />
        </div>
      </div>
    </figure>
  );
}

export function Open() {
  const T = S.open;
  return (
    <Section id="open" eyebrow={T.eyebrow} title={T.title} subtitle={T.subtitle}>
      <div className="mx-auto max-w-4xl">
        <div className={RULE}>
          <h3 className={TITLE}>{T.models.title}</h3>
          <OneAgent />
          <div className="mt-6 grid gap-x-12 gap-y-8 sm:grid-cols-[3fr_2fr]">
            {HALVES.map(({ id, href }) => {
              const half = T.models[id];
              return (
                <div key={id} className="flex flex-col">
                  <h4 className="text-base font-semibold">{half.name}</h4>
                  <Fact desc={half.desc} link={half.link} href={href} />
                </div>
              );
            })}
          </div>
        </div>
        <ul className="mt-12 grid gap-x-8 gap-y-10 md:grid-cols-3">
          {REASONS.map(({ id, href }) => {
            const reason = T.reasons[id];
            return (
              <li key={id} className={`flex flex-col ${RULE}`}>
                <h3 className={TITLE}>{reason.title}</h3>
                <Fact desc={reason.desc} link={reason.link} href={href} />
              </li>
            );
          })}
        </ul>
      </div>
    </Section>
  );
}
