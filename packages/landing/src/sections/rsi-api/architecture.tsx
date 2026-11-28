/**
 * `#architecture` section for `/rsi-api`: animated 3-layer architecture flow diagram
 * (`RsiArchitectureDiagram`) paired with interactive `white_box` / `gray_box` / `black_box`
 * perspective tabs, a hairline-framed interactive 6-step ledger that cross-highlights the
 * diagram, and a de-boxed trace-completeness & attribution summary strip.
 */
import { useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { S } from "../../lib/strings";
import { ALL_DOMAINS, ARCHITECTURE_PROFILES, type StepAvailability } from "../../lib/rsi-api-demo";
import type { AccessLevel, ArchitectureStepId } from "../../lib/rsi-api-protocol";
import { RSI_ERROR_TONE, RSI_FAMILY_TONES, VISIBILITY_TONES } from "../../lib/rsi-api-tones";
import { RsiArchitectureDiagram } from "../../components/rsi-architecture-diagram";
import { Section } from "../../components/section";

const LEVELS: readonly AccessLevel[] = ["white_box", "gray_box", "black_box"];

const AVAILABILITY_INK: Record<StepAvailability, string> = {
  available: "text-emerald-700 dark:text-emerald-300",
  conditional: "text-amber-700 dark:text-amber-300",
  unsupported_501: "text-red-700 dark:text-red-300",
};

export function RsiApiArchitecture() {
  const A = S.rsiApi.architecture;
  const [level, setLevel] = useState<AccessLevel>("white_box");
  const [selectedStep, setSelectedStep] = useState<ArchitectureStepId | null>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const tabsId = useId();

  const onTabKey = (event: KeyboardEvent) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = (LEVELS.indexOf(level) + step + LEVELS.length) % LEVELS.length;
    setLevel(LEVELS[next]!);
    tabsRef.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[next]?.focus();
  };

  const profile = ARCHITECTURE_PROFILES[level];

  return (
    <Section id="architecture" title={A.title} subtitle={A.subtitle}>
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
            {A.perspectiveLabel}
          </span>
          <div
            ref={tabsRef}
            role="tablist"
            aria-label={A.perspectiveLabel}
            className="inline-flex flex-wrap rounded-lg border border-gray-200 bg-gray-50 p-1 dark:border-gray-800 dark:bg-gray-900"
            onKeyDown={onTabKey}
          >
            {LEVELS.map((candidate) => (
              <button
                key={candidate}
                type="button"
                role="tab"
                id={`${tabsId}-tab-${candidate}`}
                aria-controls={`${tabsId}-panel`}
                aria-selected={candidate === level}
                tabIndex={candidate === level ? 0 : -1}
                onClick={() => setLevel(candidate)}
                className="rounded-md px-3 py-1.5 text-xs font-medium text-gray-600 transition-colors hover:text-gray-950 aria-selected:bg-white aria-selected:text-brand-700 aria-selected:shadow-sm dark:text-gray-400 dark:hover:text-gray-100 dark:aria-selected:bg-gray-950 dark:aria-selected:text-brand-300"
              >
                {A.accessLevels[candidate]}
              </button>
            ))}
          </div>
        </div>

        <div
          role="tabpanel"
          id={`${tabsId}-panel`}
          aria-labelledby={`${tabsId}-tab-${level}`}
          className="mt-6 space-y-6"
        >
          <RsiArchitectureDiagram level={level} activeStep={selectedStep} />

          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500 dark:text-gray-400">
              <span>{A.focusStepHint}</span>
              {selectedStep !== null && (
                <button
                  type="button"
                  onClick={() => setSelectedStep(null)}
                  className="font-medium text-brand-700 underline-offset-4 hover:underline dark:text-brand-300"
                >
                  {A.clearFocus}
                </button>
              )}
            </div>

            <div className="grid gap-px border-y border-gray-200 bg-gray-200 sm:grid-cols-2 lg:grid-cols-3 dark:border-gray-800 dark:bg-gray-800">
              {profile.steps.map((step) => {
                const copy = A.steps[step.id];
                const muted = step.availability === "unsupported_501";
                const familyTone = RSI_FAMILY_TONES[step.family];
                const selected = selectedStep === step.id;
                return (
                  <button
                    key={step.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() =>
                      setSelectedStep((current) => (current === step.id ? null : step.id))
                    }
                    className={`flex h-full flex-col justify-between p-4 text-left transition-colors ${
                      selected
                        ? "bg-brand-50/70 dark:bg-brand-950/35"
                        : "bg-white hover:bg-gray-50 dark:bg-gray-950 dark:hover:bg-gray-900"
                    } ${muted && !selected ? "opacity-65" : ""}`}
                  >
                    <div>
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="text-sm font-semibold text-gray-900 tabular-nums dark:text-gray-100">
                          {copy.title}
                        </span>
                        <span
                          className={`text-xs font-medium ${AVAILABILITY_INK[step.availability]}`}
                        >
                          {A.availability[step.availability]}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-5 text-gray-600 dark:text-gray-300">
                        {copy.detail}
                      </p>
                    </div>
                    {step.methods.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-x-2.5 gap-y-1 font-mono text-xs">
                        {step.methods.map((method) => (
                          <span
                            key={method}
                            className={muted ? RSI_ERROR_TONE.ink : familyTone.ink}
                          >
                            {method}
                          </span>
                        ))}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-t border-gray-200 pt-5 dark:border-gray-800">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-semibold text-gray-700 dark:text-gray-200">
                {A.domainsLabel}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {ALL_DOMAINS.map((domain) => {
                  const vis = profile.visibility[domain];
                  const tone = VISIBILITY_TONES[vis];
                  return (
                    <span
                      key={domain}
                      className={`inline-flex items-center gap-1.5 rounded-sm px-2 py-0.5 font-mono text-xs ${tone.ground} ${tone.ink}`}
                    >
                      <span>{A.domains[domain]}</span>
                      <span>{A.visibility[vis]}</span>
                    </span>
                  );
                })}
              </div>
            </div>

            <p className="mt-3 text-sm leading-6 text-gray-700 dark:text-gray-200">
              {A.boxNotes[level]}
            </p>

            <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
              <p className="text-gray-600 dark:text-gray-300">
                <span className="font-semibold text-gray-900 dark:text-gray-100">
                  {A.attributionLabel}:{" "}
                </span>
                {profile.skillAttributionAllowed ? A.attributionAllowed : A.attributionBlocked}
              </p>
              <p className="text-gray-600 dark:text-gray-300">
                <span className="font-semibold text-gray-900 dark:text-gray-100">
                  {A.writebackLabel}:{" "}
                </span>
                {profile.writebackAllowed ? A.writebackAllowed : A.writebackBlocked}
              </p>
            </div>
          </div>
        </div>

        <ol className="sr-only">
          {profile.steps.map((step) => (
            <li key={step.id}>
              {A.steps[step.id].title}: {A.steps[step.id].detail} (
              {A.availability[step.availability]})
            </li>
          ))}
        </ol>
      </div>
    </Section>
  );
}
