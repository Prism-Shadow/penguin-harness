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
import { Button, Input } from "@prismshadow/penguin-ui";
import { S, type CardPriceSlot, type ModalityPrices } from "@prismshadow/penguin-web/internal";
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
 * The folded block under the text price fields: a text toggle, then a small table — image, video
 * and audio rows under the three bucket columns, and a tool-call row with only the output cell,
 * priced per call.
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
  const cell = (key: ModalityPriceKey, label: string, perCall = false) => (
    <Input
      key={key}
      aria-label={label}
      size="sm"
      value={inputs[key]}
      inputMode="decimal"
      disabled={!canEdit}
      error={errors[key]}
      onChange={(e) => onChange(key, e.target.value)}
      className="text-right font-mono"
      affix={{
        leading: currencySymbol,
        trailing: perCall ? S.models.priceUnitPerCall : S.models.priceUnitShort,
      }}
      placeholder={perCall ? S.models.modalityToolPriceBlank : S.models.modalityPriceBlank}
    />
  );
  return (
    <div className="space-y-2">
      <Button variant="link" size="sm" aria-expanded={open} onClick={onToggle}>
        {S.models.modalityPricesToggle}
      </Button>
      {open && (
        <div className="grid grid-cols-[auto_1fr_1fr_1fr] items-start gap-x-2 gap-y-1.5">
          <span />
          {BUCKETS.map((b) => (
            <span key={b} className="text-xs font-semibold text-gray-600 dark:text-gray-400">
              {bucketLabel[b]}
            </span>
          ))}
          {MEDIA.map((m) => [
            <span
              key={`${m}-label`}
              className="pt-1.5 text-xs font-semibold text-gray-600 dark:text-gray-400"
            >
              {rowLabel[m]}
            </span>,
            ...BUCKETS.map((b) => cell(`${m}.${b}`, `${rowLabel[m]} · ${bucketLabel[b]}`)),
          ])}
          <span className="pt-1.5 text-xs font-semibold text-gray-600 dark:text-gray-400">
            {rowLabel.tool}
          </span>
          <span />
          <span />
          {cell("tool.output", `${rowLabel.tool} · ${bucketLabel.output}`, true)}
        </div>
      )}
    </div>
  );
}

/** One slot as the card prints it, through the page's own price display. */
export function cardPriceText(slot: CardPriceSlot, display: (usd: string) => string): string {
  const price = display(String(slot.usd));
  if (slot.tag === undefined) return price;
  if (slot.tag === "tool") return `${price}${S.models.priceUnitPerCall}`;
  return `${S.models.modalityTag[slot.tag]} ${price}`;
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
    if (parts.length > 0) lines.push(`${names[m]}: ${parts.join(" · ")}`);
  }
  if (prices.tool?.output !== undefined) {
    lines.push(
      `${S.models.modalityTool}: ${display(String(prices.tool.output))}${S.models.priceUnitPerCall}`,
    );
  }
  return lines.length > 0 ? S.models.modalityPricesTitle(lines.join("\n")) : undefined;
}
