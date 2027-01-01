/**
 * Where a user's data is kept, and where its content goes: to the model service the user picks and
 * the services the user turns on. Every line of it is a finding of the network report (packages/docs/content/network-report),
 * which the link opens; what it may say changes with that report.
 */
import { S } from "../../lib/strings";
import { DOCS_URL } from "../../lib/links";
import { useArrival } from "../../lib/use-arrival";
import { ModelMark } from "../adapters/logos";
import type { ModelVendor } from "../adapters/models";
import { ArrowRightIcon } from "../../components/icons";
import "./data-path.css";

/** Where each of S.results.place.kept is, by default; the last, the project files, where the user has them. */
const PATHS = [
  "~/.penguin/data/…/traces",
  "~/.penguin/data/…/agent_state",
  "~/.penguin/data/…/.project_config.toml",
];

/** A few of the services there are to pick from. */
const SERVICES: readonly ModelVendor[] = ["openai", "anthropic", "google", "deepseek", "qwen"];

export function DataPath() {
  const T = S.results.place;
  const { ref, arrived } = useArrival<HTMLDivElement>();
  return (
    <div className="data-path" role="group" aria-labelledby="data-path-name">
      <div className="data-path-head">
        <h3 id="data-path-name" className="text-lg font-semibold tracking-tight">
          {T.name}
        </h3>
        <p className="text-sm text-(--look-soft) min-[900px]:ml-auto">{T.finding}</p>
      </div>
      <div ref={ref} className="data-path-figure" data-arrived={arrived}>
        <div className="look-panel data-path-machine">
          <p className="text-base font-semibold">{T.machine}</p>
          <dl>
            {T.kept.map((what, index) => (
              <div key={what}>
                <dt className="text-sm font-medium">{what}</dt>
                <dd className="text-sm text-(--look-faint)">
                  {PATHS[index] ? <code className="look-note">{PATHS[index]}</code> : T.folder}
                </dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="data-path-way">
          <span className="look-note">{T.sent}</span>
          <span className="data-path-wire" aria-hidden />
        </div>
        <div className="look-panel data-path-service">
          <p className="text-base font-semibold">{T.service}</p>
          <ul aria-hidden>
            {SERVICES.map((vendor) => (
              <li key={vendor}>
                <ModelMark model={vendor} />
              </li>
            ))}
          </ul>
          <p className="text-sm text-(--look-soft)">{T.local}</p>
          <p className="data-path-others text-base font-semibold">{T.others}</p>
          <p className="mt-1 text-sm text-(--look-soft)">{T.othersSuch}</p>
        </div>
      </div>
      <p className="mt-6 flex flex-wrap items-baseline gap-x-6 gap-y-2 text-sm leading-6 text-(--look-faint)">
        <span className="max-w-3xl text-pretty">{T.method}</span>
        <a
          href={`${DOCS_URL}network-report/`}
          className="inline-flex items-center gap-1.5 font-medium text-(--look-accent) hover:underline min-[900px]:ml-auto"
        >
          {T.report}
          <ArrowRightIcon className="h-3.5 w-3.5" />
        </a>
      </p>
    </div>
  );
}
