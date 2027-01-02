/**
 * Shared section shells: anchor id, header, content. `HomeSection` is a section of the home page's
 * look (look.css), with its title alone on the left; `Section` is one of the other pages', with a
 * centred header (eyebrow / title / subtitle).
 */
import type { ReactNode } from "react";
import { Phrases } from "./phrases";

export function Section({
  id,
  eyebrow,
  title,
  subtitle,
  children,
  className = "",
}: {
  id?: string;
  /** A short line above the title. */
  eyebrow?: string;
  title?: string;
  /** A list renders one line per entry (deliberate breaks, e.g. the 1×/100× pair); a string wraps naturally. */
  subtitle?: string | readonly string[];
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`px-4 py-16 sm:px-6 sm:py-24 ${className}`}>
      <div id={id} className={`mx-auto max-w-6xl ${id ? "section-anchor" : ""}`}>
        {(title || subtitle) && (
          <div className="mx-auto mb-10 max-w-4xl text-center sm:mb-14">
            {eyebrow && (
              <p className="mb-3 text-sm font-semibold text-balance break-keep text-brand-600 [overflow-wrap:break-word] sm:text-base dark:text-brand-300">
                {eyebrow}
              </p>
            )}
            {title && (
              // keep-all: a CJK heading breaks at its spaces and punctuation, never inside a word.
              <h2 className="text-3xl font-semibold tracking-tight text-balance break-keep [overflow-wrap:break-word] sm:text-4xl">
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="mx-auto mt-4 max-w-3xl text-base leading-7 text-balance text-gray-600 dark:text-gray-400">
                {typeof subtitle === "string"
                  ? subtitle
                  : subtitle.map((line) => (
                      // A short deliberate line: CJK breaks at spaces and punctuation, never one
                      // character onto a line of its own.
                      <span
                        key={line}
                        className="block text-balance break-keep [overflow-wrap:break-word]"
                      >
                        {line}
                      </span>
                    ))}
              </p>
            )}
          </div>
        )}
        {children}
      </div>
    </section>
  );
}

export function HomeSection({
  id,
  aliases = [],
  title,
  children,
}: {
  id: string;
  /** Older anchors that links elsewhere still name: they land here too. */
  aliases?: readonly string[];
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="look-section">
      <div id={id} className="look-wrap section-anchor">
        {aliases.map((alias) => (
          <div key={alias} id={alias} className="section-anchor" />
        ))}
        <h2 className="look-title">
          <Phrases>{title}</Phrases>
        </h2>
        {children}
      </div>
    </section>
  );
}
