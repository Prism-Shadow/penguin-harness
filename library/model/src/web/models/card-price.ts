/**
 * The price line on a model card, read the way MMSP's model page reads its price columns: each of
 * the three buckets is a per-million figure in the display currency, two decimals from 1 up and
 * three significant digits below, trailing zeros dropped. The output shows the price of what the
 * model makes, an image or video model's images or video. That price, and one standing in for a
 * text price of 0 (cardPriceSlot), comes after the modality's full name, and a per-call price ends
 * in the per-call unit.
 * Design: specs/06-PROTOTYPE.md「模型配置页」.
 */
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

/**
 * A price as the card prints it: 216.666667 as 216.67, 0.0028 as 0.0028, 2.501 as 2.5. The stored
 * figure keeps its six decimals; only the display rounds, so a per-second rate stored per million
 * Tokens does not read as a price quoted to the ten-thousandth.
 */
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

/**
 * Whether the hover note listing a row's modality and per-call prices says anything the line does
 * not. Each price the note would list is already on the line when the bucket's slot shows it under
 * its own modality, or when it is 0 and the slot reads 0.
 */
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

/**
 * The hover note on the card's price line: every modality and per-call price the row carries
 * (modalityPricesNote), after the text output price where the line shows another in its place.
 * Undefined for a row priced as text throughout, and for one whose note would only repeat the
 * line — a search tool's single per-call price, a speech model's audio input prices — since a
 * tooltip that restates what is in view adds nothing to read.
 */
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
