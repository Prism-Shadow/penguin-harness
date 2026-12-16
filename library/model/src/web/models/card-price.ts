/**
 * The price line on a model card, read the way MMSP's model page reads its price columns: each of
 * the three buckets is a per-million figure in the display currency, two decimals from 1 up and
 * three significant digits below, trailing zeros dropped. A bucket whose text price is 0 while a
 * modality has its own (cardPriceSlot) shows that price after the modality's full name, and a
 * per-call price ends in the per-call unit.
 * Design: specs/06-PROTOTYPE.md「模型配置页」.
 */
import {
  S,
  USD_TO_CNY,
  cardPriceSlot,
  type CardPriceSlot,
  type Currency,
} from "@prismshadow/penguin-web/internal";
import type { UsageRates } from "@prismshadow/penguin-core/usage-cost";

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

/** The card's line: cache hit, cache miss and output, in that order. */
export function cardPriceLine(rates: UsageRates, currency: Currency): string {
  return (["cacheRead", "cacheWrite", "output"] as const)
    .map((b) => cardPriceText(cardPriceSlot(rates, b), currency))
    .join(" / ");
}
