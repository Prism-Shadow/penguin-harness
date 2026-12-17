/**
 * The model dialog's "Price by modality" block, and the conversions between a row's per-modality
 * prices and the text fields that edit them.
 *
 * The dialog's three price fields are the TEXT prices. A row may also price image, video and
 * audio Tokens per bucket, and a billed tool call per call; a blank field here follows the
 * bucket's text price (a blank per-call price costs nothing). The block starts folded and opens
 * on its own when the row already has any of these prices, so a stored price is never hidden.
 * Design: specs/06-PROTOTYPE.md「模型配置页」; specs/05-ARCHITECTURE.md「模型价格」.
 */
import { useId } from "react";
import {
  Field,
  FieldError,
  FieldLabel,
  Fold,
  FoldContent,
  FoldTrigger,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "@prismshadow/penguin-kit";
import { S, type ModalityPrices } from "@prismshadow/penguin-web/internal";
import type { BucketRates } from "@prismshadow/penguin-core/usage-cost";

export type { ModalityPrices };

const MEDIA = ["image", "video", "audio"] as const;
const BUCKETS = ["cacheRead", "cacheWrite", "output"] as const;
type Media = (typeof MEDIA)[number];
type Bucket = (typeof BUCKETS)[number];

/** One editable price: a medium's bucket, or the per-call tool price. */
export type ModalityPriceKey = `${Media}.${Bucket}` | "tool.output";

export const MODALITY_PRICE_KEYS: readonly ModalityPriceKey[] = [
  ...MEDIA.flatMap((m) => BUCKETS.map((b) => `${m}.${b}` as const)),
  "tool.output",
];

/** The block's fields as typed, in the display currency ("" = follows the text price). */
export type ModalityPriceInputs = Record<ModalityPriceKey, string>;

function storedPrice(
  prices: ModalityPrices | undefined,
  key: ModalityPriceKey,
): number | undefined {
  if (key === "tool.output") return prices?.tool?.output;
  const [m, b] = key.split(".") as [Media, Bucket];
  return prices?.[m]?.[b];
}

/** Stored prices as the fields show them, through the dialog's own USD → input conversion. */
export function modalityInputsOf(
  prices: ModalityPrices | undefined,
  toInput: (usd: string) => string,
): ModalityPriceInputs {
  const out = {} as ModalityPriceInputs;
  for (const key of MODALITY_PRICE_KEYS) {
    const v = storedPrice(prices, key);
    out[key] = v === undefined ? "" : toInput(String(v));
  }
  return out;
}

/** Whether any field holds a price. */
export function hasModalityInput(inputs: ModalityPriceInputs | undefined): boolean {
  return inputs !== undefined && MODALITY_PRICE_KEYS.some((k) => inputs[k].trim() !== "");
}

/** The fields that do not hold a non-negative number, each with the message to show under it. */
export function modalityInputErrors(
  inputs: ModalityPriceInputs | undefined,
): Partial<Record<ModalityPriceKey, string>> {
  const errs: Partial<Record<ModalityPriceKey, string>> = {};
  if (inputs === undefined) return errs;
  for (const key of MODALITY_PRICE_KEYS) {
    const v = inputs[key].trim();
    if (v !== "" && !(Number.isFinite(Number(v)) && Number(v) >= 0)) {
      errs[key] = S.models.pricingInvalid;
    }
  }
  return errs;
}

/**
 * The fields back as stored prices: each through `toUsd` (the dialog's priceToSubmit, which keeps
 * an untouched field's stored number byte for byte), blanks dropped. Undefined when nothing is left.
 */
export function modalityPricesOf(
  inputs: ModalityPriceInputs,
  toUsd: (input: string, storedUsd: string | undefined) => string,
  stored: ModalityPrices | undefined,
): ModalityPrices | undefined {
  const out: ModalityPrices = {};
  for (const key of MODALITY_PRICE_KEYS) {
    if (inputs[key].trim() === "") continue;
    const prior = storedPrice(stored, key);
    const usd = Number(toUsd(inputs[key], prior === undefined ? undefined : String(prior)));
    if (!Number.isFinite(usd)) continue;
    if (key === "tool.output") {
      out.tool = { output: usd };
      continue;
    }
    const [m, b] = key.split(".") as [Media, Bucket];
    const rates: BucketRates = out[m] ?? {};
    rates[b] = usd;
    out[m] = rates;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * The folded block under the text price fields: a chevron toggle, then image, video and audio
 * rows of three bucket fields, and a tool-call row with only the output field, priced per call.
 */
export function ModalityPricesEditor({
  open,
  onToggle,
  inputs,
  errors,
  canEdit,
  currencySymbol,
  onChange,
}: {
  open: boolean;
  onToggle: () => void;
  inputs: ModalityPriceInputs;
  errors: Partial<Record<ModalityPriceKey, string>>;
  canEdit: boolean;
  currencySymbol: string;
  onChange: (key: ModalityPriceKey, value: string) => void;
}) {
  const ids = useId();
  const rowLabel: Record<Media | "tool", string> = {
    image: S.models.modalityImage,
    video: S.models.modalityVideo,
    audio: S.models.modalityAudio,
    tool: S.models.modalityTool,
  };
  const bucketLabel: Record<Bucket, string> = {
    cacheRead: S.models.bucketCacheRead,
    cacheWrite: S.models.bucketCacheWrite,
    output: S.models.bucketOutput,
  };
  // The text price fields' look, one rung down: the currency before the box, the unit after it.
  const cell = (key: ModalityPriceKey, label: string, perCall = false) => (
    <Field key={key} data-invalid={errors[key] !== undefined || undefined}>
      <InputGroup>
        <InputGroupAddon>
          <InputGroupText>{currencySymbol}</InputGroupText>
        </InputGroupAddon>
        <InputGroupInput
          aria-label={label}
          value={inputs[key]}
          inputMode="decimal"
          disabled={!canEdit}
          aria-invalid={errors[key] !== undefined || undefined}
          onChange={(e) => onChange(key, e.target.value)}
          className="text-right font-mono"
          placeholder={perCall ? S.models.modalityToolPriceBlank : S.models.modalityPriceBlank}
        />
        <InputGroupAddon align="inline-end">
          <InputGroupText>
            {perCall ? S.models.priceUnitPerCall : S.models.priceUnitShort}
          </InputGroupText>
        </InputGroupAddon>
      </InputGroup>
      <FieldError>{errors[key]}</FieldError>
    </Field>
  );
  // Each modality is a labelled row of three fields under the three text price fields above,
  // in the same columns, so a column means the same bucket all the way down; the tool-call row
  // has only the output cell. A fold like the dialog's own Details, one rung inside it.
  return (
    <Fold open={open} onOpenChange={onToggle} className="flex flex-col gap-2">
      <FoldTrigger size="xs" className="self-start">
        {S.models.modalityPricesToggle}
      </FoldTrigger>
      <FoldContent keepMounted className="flex flex-col gap-3">
        {MEDIA.map((m) => (
          <div key={m} role="group" aria-labelledby={`${ids}-${m}`} className="flex flex-col gap-2">
            <FieldLabel id={`${ids}-${m}`}>{rowLabel[m]}</FieldLabel>
            <div className="grid items-start gap-4 sm:grid-cols-3">
              {BUCKETS.map((b) => cell(`${m}.${b}`, `${rowLabel[m]} · ${bucketLabel[b]}`))}
            </div>
          </div>
        ))}
        <div role="group" aria-labelledby={`${ids}-tool`} className="flex flex-col gap-2">
          <FieldLabel id={`${ids}-tool`}>{rowLabel.tool}</FieldLabel>
          <div className="grid items-start gap-4 sm:grid-cols-3">
            <div className="sm:col-start-3">
              {cell("tool.output", `${rowLabel.tool} · ${bucketLabel.output}`, true)}
            </div>
          </div>
        </div>
      </FoldContent>
    </Fold>
  );
}

/**
 * The hover note listing a row's modality and per-call prices, one line per modality; undefined
 * for a row priced as text throughout.
 */
export function modalityPricesNote(
  prices: ModalityPrices,
  display: (usd: string) => string,
): string | undefined {
  const names: Record<Media, string> = {
    image: S.models.modalityImage,
    video: S.models.modalityVideo,
    audio: S.models.modalityAudio,
  };
  const bucketNames: Record<Bucket, string> = {
    cacheRead: S.models.bucketCacheRead,
    cacheWrite: S.models.bucketCacheWrite,
    output: S.models.bucketOutput,
  };
  const lines: string[] = [];
  for (const m of MEDIA) {
    const r = prices[m];
    if (r === undefined) continue;
    const parts = BUCKETS.filter((b) => r[b] !== undefined).map(
      (b) => `${bucketNames[b]} ${display(String(r[b]))}`,
    );
    if (parts.length > 0) lines.push(S.models.modalityPriceLine(names[m], parts.join(" · ")));
  }
  if (prices.tool?.output !== undefined) {
    lines.push(
      S.models.modalityPriceLine(
        S.models.modalityTool,
        `${display(String(prices.tool.output))}${S.models.priceUnitPerCall}`,
      ),
    );
  }
  // The tooltip is one paragraph, so the modalities are joined on one line.
  return lines.length > 0 ? lines.join(S.models.modalityPricesSeparator) : undefined;
}
