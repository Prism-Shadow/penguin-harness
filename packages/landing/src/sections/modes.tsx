/**
 * The modes a conversation can turn on beside the "+" of its text box: one row per mode, its name
 * and what it does. Text alone, because the switch itself is shown in the product.
 */
import { S } from "../lib/strings";
import { Section } from "../components/section";

/** In the order of the product's own menu. */
const MODES = ["multiSession", "explore", "evolve"] as const;

export function Modes() {
  const T = S.modes;
  return (
    <Section id="modes" title={T.title} subtitle={T.subtitle}>
      <div className="mx-auto max-w-4xl">
        <dl className="divide-y divide-gray-200 rounded-xl border border-gray-200 bg-white px-5 sm:px-8 dark:divide-gray-800 dark:border-gray-800 dark:bg-gray-900">
          {MODES.map((id) => (
            <div key={id} className="py-6 md:grid md:grid-cols-[12rem_minmax(0,1fr)] md:gap-x-8">
              <dt className="text-lg leading-7 font-semibold tracking-tight">{T.items[id].name}</dt>
              <dd className="mt-1.5 text-base leading-7 text-pretty text-gray-600 md:mt-0 dark:text-gray-400">
                {T.items[id].desc}
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-6 text-center text-sm leading-6 text-pretty text-gray-600 dark:text-gray-400">
          {T.foot}
        </p>
      </div>
    </Section>
  );
}
