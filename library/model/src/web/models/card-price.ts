/** What a model costs, as figures to show: per million Tokens in the display currency. */
import {
  S,
  USD_TO_CNY,
  cardPriceSlot,
  pickModalityPrices,
  type CardPriceSlot,
  type Currency,
} from "@prismshadow/penguin-web/internal";
import type { UsageRates } from "@prismshadow/penguin-core/usage-cost";
import { modalityPricesNote } from "./model-modality-prices";

const CURRENCY_SYMBOL: Record<Currency, string> = { USD: "$", CNY: "¥" };

/** Two decimals from 1 up, three digits below; the stored one keeps its six decimals. */
function figure(v: number): string {
  if (!Number.isFinite(v) || v === 0) return "0";
  return String(v >= 1 ? Math.round(v * 100) / 100 : Number(v.toPrecision(3)));
}

/** A USD price in the display currency, with its symbol. */
export function cardPrice(usd: number, currency: Currency): string {
  return `${CURRENCY_SYMBOL[currency]}${figure(currency === "CNY" ? usd * USD_TO_CNY : usd)}`;
}

/** One slot as the card prints it: the price, after its modality's name or before the per-call unit. */
export function cardPriceText(slot: CardPriceSlot, currency: Currency): string {
  const price = cardPrice(slot.usd, currency);
  if (slot.tag === undefined) return price;
  if (slot.tag === "tool") return `${price}${S.models.priceUnitPerCall}`;
  return `${S.models.modalityTag[slot.tag]} ${price}`;
}

const BUCKETS = ["cacheRead", "cacheWrite", "output"] as const;

/** The card's line: cache hit, cache miss and output, in that order. */
export function cardPriceLine(rates: UsageRates, currency: Currency): string {
  return BUCKETS.map((b) => cardPriceText(cardPriceSlot(rates, b), currency)).join(" / ");
}

/** The text output price, where the line shows what the model makes in its place. */
function hiddenTextOutput(rates: UsageRates): number | undefined {
  return rates.output !== 0 && cardPriceSlot(rates, "output").tag !== undefined
    ? rates.output
    : undefined;
}

/** Whether the note says anything that the line doesn't. */
function noteAddsToLine(rates: UsageRates): boolean {
  if (hiddenTextOutput(rates) !== undefined) return true;
  const onLine = (bucket: (typeof BUCKETS)[number], usd: number, tag: CardPriceSlot["tag"]) => {
    const slot = cardPriceSlot(rates, bucket);
    return slot.usd === usd && (slot.tag === tag || usd === 0);
  };
  for (const m of ["image", "video", "audio"] as const) {
    for (const b of BUCKETS) {
      const usd = rates[m]?.[b];
      if (usd !== undefined && !onLine(b, usd, m)) return true;
    }
  }
  const call = rates.tool?.output;
  return call !== undefined && !onLine("output", call, "tool");
}

/** Every modality's price; undefined where it would only repeat the line. */
export function cardPriceNote(rates: UsageRates, currency: Currency): string | undefined {
  if (!noteAddsToLine(rates)) return undefined;
  const note = modalityPricesNote(pickModalityPrices(rates), (usd) =>
    cardPrice(Number(usd || "0"), currency),
  );
  const text = hiddenTextOutput(rates);
  if (text === undefined || note === undefined) return note;
  const line = S.models.modalityPriceLine(
    S.models.modalityText,
    `${S.models.bucketOutput} ${cardPrice(text, currency)}`,
  );
  return `${line}${S.models.modalityPricesSeparator}${note}`;
}
