/**
 * The models' side: every vendor with the API it is called through, and what the model in use
 * brings with it. The two models of the conversation stand in one place, one of them shown.
 */
import { ModelMark } from "./logos";
import { MODEL_VENDORS, MODELS_IN_USE, THINKING_LEVEL, VENDOR_API } from "./models";
import type { ModelInUse } from "./models";
import type { AdaptersStrings } from "./strings";

const dollars = (amount: number) => `$${amount < 0.01 ? amount.toFixed(4) : amount.toFixed(2)}`;
const tokens = (thousands: number) =>
  thousands >= 1000 ? `${thousands / 1000}M` : `${thousands}K`;

export function VendorList({ s, inUse }: { s: AdaptersStrings; inUse: ModelInUse }) {
  return (
    <ul className="vendors">
      {MODEL_VENDORS.map((vendor) => (
        <li key={vendor} data-on={vendor === inUse.vendor}>
          <span className="adapters-tile" aria-hidden="true">
            <ModelMark model={vendor} />
          </span>
          <span className="vendor-name">{s.models[vendor]}</span>
          <span className="vendor-api">{VENDOR_API[vendor]}</span>
        </li>
      ))}
    </ul>
  );
}

function Spec({ s, model, shown }: { s: AdaptersStrings; model: ModelInUse; shown: boolean }) {
  const t = s.spec;
  const prices = [
    [t.cacheRead, model.price.cacheRead],
    [t.cacheWrite, model.price.cacheWrite],
    [t.output, model.price.output],
  ] as const;
  return (
    <div className="spec" data-shown={shown} aria-hidden={!shown}>
      <p className="spec-model">
        {model.name}
        <small>
          {VENDOR_API[model.vendor]}
          <span> API</span>
        </small>
      </p>
      <dl>
        <div>
          <dt>{t.context}</dt>
          <dd>{tokens(model.context)}</dd>
        </div>
        <div>
          <dt>{t.cache}</dt>
          <dd>{t.caches[model.cache]}</dd>
        </div>
        <div data-wide>
          <dt>{t.thinking}</dt>
          <dd className="spec-levels">
            {model.levels.map((level) => (
              <span key={level} data-on={level === THINKING_LEVEL}>
                {t.levels[level]}
              </span>
            ))}
          </dd>
        </div>
        <div data-wide>
          <dt>{t.price}</dt>
          <dd className="spec-prices">
            {prices.map(([label, amount]) => (
              <span key={label}>
                <b>{dollars(amount)}</b>
                <small>{label}</small>
              </span>
            ))}
          </dd>
        </div>
      </dl>
    </div>
  );
}

export function Specs({ s, inUse }: { s: AdaptersStrings; inUse: ModelInUse }) {
  return (
    <div className="specs">
      {MODELS_IN_USE.map((model) => (
        <Spec key={model.name} s={s} model={model} shown={model === inUse} />
      ))}
    </div>
  );
}
