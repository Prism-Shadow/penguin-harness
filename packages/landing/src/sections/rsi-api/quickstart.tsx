/**
 * `#quickstart` section for `/rsi-api`: 2-step external Adapter guide mirroring `AmspQuickstart`
 * (Step 1 hairline two-column connection topology comparison + bind/token security note; Step 2
 * keyboard-accessible `curl` / `typescript` tabs plus compact `CopyRsiPromptButton`).
 */
import { useId, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { highlightSiteCode, SiteCodeBlock } from "@prismshadow/penguin-ui/site";
import { S } from "../../lib/strings";
import {
  RSI_CURL_FLOW,
  RSI_CURL_RESPONSE,
  RSI_TOPOLOGIES,
  RSI_TS_ADAPTER,
} from "../../lib/rsi-api-quickstart";
import { Section } from "../../components/section";
import { CodeCard } from "../../components/code-card";
import { CopyRsiPromptButton } from "../../components/copy-rsi-prompt-button";

const WAYS = ["curl", "typescript"] as const;
type Way = (typeof WAYS)[number];

function QuickstartStep({
  index,
  title,
  children,
}: {
  index: number;
  title: string;
  children: ReactNode;
}) {
  return (
    <li className="grid gap-x-5 gap-y-3 md:grid-cols-[1.75rem_minmax(0,1fr)]">
      <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-gray-900 text-xs font-semibold text-white tabular-nums dark:bg-gray-100 dark:text-gray-900">
        {index}
      </span>
      <div className="min-w-0">
        <h3 className="text-lg font-semibold tracking-tight">{title}</h3>
        <div className="mt-3 space-y-3">{children}</div>
      </div>
    </li>
  );
}

export function RsiApiQuickstart() {
  const Q = S.rsiApi.quickstart;
  const [way, setWay] = useState<Way>("curl");
  const tabsId = useId();
  const tabsRef = useRef<HTMLDivElement>(null);

  const onTabKey = (event: KeyboardEvent) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = (WAYS.indexOf(way) + step + WAYS.length) % WAYS.length;
    setWay(WAYS[next]!);
    tabsRef.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[next]?.focus();
  };

  return (
    <Section id="quickstart" title={Q.title}>
      <ol className="mx-auto max-w-4xl space-y-12">
        <QuickstartStep index={1} title={Q.step1.title}>
          <p className="text-sm leading-6 text-gray-600 dark:text-gray-300">{Q.step1.subtitle}</p>
          <div className="grid divide-y divide-gray-200 border-y border-gray-200 sm:grid-cols-2 sm:divide-x sm:divide-y-0 dark:divide-gray-800 dark:border-gray-800">
            {RSI_TOPOLOGIES.map((topology) => {
              const copy = Q.step1.topologies[topology.id];
              return (
                <div key={topology.id} className="py-4 sm:px-5 sm:first:pl-0 sm:last:pr-0">
                  <h4 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                    {copy.name}
                  </h4>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
                    <span>
                      {Q.step1.modesLabel}:{" "}
                      <span className="font-mono text-gray-800 dark:text-gray-200">
                        {JSON.stringify(topology.connectionModes)}
                      </span>
                    </span>
                    <span>
                      {Q.step1.bindLabel}:{" "}
                      <span className="font-mono text-gray-800 dark:text-gray-200">
                        {topology.bindAddress}
                      </span>
                    </span>
                  </div>
                  <p className="mt-2 text-sm leading-6 text-gray-600 dark:text-gray-300">
                    {copy.summary}
                  </p>
                </div>
              );
            })}
          </div>
          <p className="text-xs leading-5 text-gray-500 dark:text-gray-400">
            {Q.step1.securityNote}
          </p>
        </QuickstartStep>

        <QuickstartStep index={2} title={Q.step2.title}>
          <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b border-gray-200 dark:border-gray-800">
            <div
              ref={tabsRef}
              role="tablist"
              aria-label={Q.step2.label}
              className="flex gap-1"
              onKeyDown={onTabKey}
            >
              {WAYS.map((candidate) => (
                <button
                  key={candidate}
                  type="button"
                  role="tab"
                  id={`${tabsId}-tab-${candidate}`}
                  aria-controls={`${tabsId}-panel`}
                  aria-selected={candidate === way}
                  tabIndex={candidate === way ? 0 : -1}
                  onClick={() => setWay(candidate)}
                  className="-mb-px border-b-2 border-transparent px-3 py-2 text-sm text-gray-500 transition-colors hover:text-gray-900 aria-selected:border-brand-600 aria-selected:font-medium aria-selected:text-brand-700 dark:text-gray-400 dark:hover:text-gray-100 dark:aria-selected:border-brand-400 dark:aria-selected:text-brand-300"
                >
                  {Q.step2[candidate]}
                </button>
              ))}
            </div>
            <div className="pb-2">
              <CopyRsiPromptButton compact />
            </div>
          </div>

          <div
            role="tabpanel"
            id={`${tabsId}-panel`}
            aria-labelledby={`${tabsId}-tab-${way}`}
            className="space-y-3"
          >
            {way === "curl" ? (
              <>
                <CodeCard code={RSI_CURL_FLOW} label="curl" className="amsp-wrap" />
                <CodeCard code={RSI_CURL_RESPONSE} label={Q.step2.response} className="amsp-wrap" />
              </>
            ) : (
              <div className="amsp-code overflow-hidden rounded-xl border border-gray-200 bg-gray-50 dark:border-gray-800 dark:bg-gray-900">
                <SiteCodeBlock
                  code={RSI_TS_ADAPTER}
                  language="typescript"
                  highlight={highlightSiteCode}
                />
              </div>
            )}
          </div>
        </QuickstartStep>
      </ol>
    </Section>
  );
}
