/**
 * Budgets on screen versus budgets on the wire.
 *
 * A budget is a MONTHLY cap — one calendar month in the organization's timezone — and the
 * server both stores it (in `org_chart.yaml`) and returns it in USD. The reader, though,
 * chooses the currency this App writes money in (state/theme.ts), so a budget box speaks that
 * currency and these helpers do the two conversions around it: what was typed becomes USD on
 * save, and what is stored becomes the reader's currency when the box is filled in.
 *
 * The rate is the App's one fixed rate (USD_TO_CNY) and a stored amount is rounded to cents,
 * so an amount typed in CNY and read back can land a fraction of a fen away from what was
 * typed. That is why a box in CNY says underneath it what it is actually going to store.
 */
import { USD_TO_CNY, type Currency, type Strings } from "@prismshadow/penguin-web/internal";

/** The symbol each currency writes its amounts with (the same two lib/format spells). */
const CURRENCY_SYMBOL: Record<Currency, string> = { USD: "$", CNY: "¥" };

/** Cents: the precision a stored budget is kept at, and what both directions round to. */
function cents(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * What a budget box holds, as the server stores it: null for an empty box (unbounded), the
 * amount in USD otherwise.
 *
 * Text that is not a non-negative number also reads as an empty box. Every caller validates
 * first (`isBudgetText`) and never reaches that branch — silently lifting a cap because of a
 * typo is exactly what the validation is there to prevent.
 */
export function toStoredUsd(text: string, currency: Currency): number | null {
  const t = text.trim();
  if (t === "") return null;
  const typed = Number(t);
  if (!Number.isFinite(typed) || typed < 0) return null;
  return cents(currency === "CNY" ? typed / USD_TO_CNY : typed);
}

/**
 * The other direction: a stored USD amount as the text a box starts with, in the reader's
 * currency. An unbounded budget starts the box empty.
 */
export function fromStoredUsd(usd: number | null | undefined, currency: Currency): string {
  if (usd == null || !Number.isFinite(usd)) return "";
  return String(cents(currency === "CNY" ? usd * USD_TO_CNY : usd));
}

/**
 * An organization's money on screen: the reader's currency, digits grouped, always two decimals
 * (budgets and spend are kept to the cent, so "$0.9400" beside "$1.10" said nothing more), and
 * "<$0.01" for a charge under a cent rather than a zero it is not. `compact` writes an amount of
 * a million or more short ("$9.9M"), for a summary card.
 */
export function formatOrgMoney(
  usd: number | null | undefined,
  currency: Currency,
  opts?: { compact?: boolean },
): string {
  if (usd == null || !Number.isFinite(usd)) return "—";
  const symbol = CURRENCY_SYMBOL[currency];
  const v = currency === "CNY" ? usd * USD_TO_CNY : usd;
  const sign = v < 0 ? "-" : "";
  const abs = Math.abs(v);
  if (abs > 0 && abs < 0.005) return `${sign}<${symbol}0.01`;
  if (opts?.compact === true && abs >= 1_000_000) {
    const short = abs.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });
    return `${sign}${symbol}${short}`;
  }
  const figure = abs.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${sign}${symbol}${figure}`;
}

/** True while a budget box holds something usable: empty (unbounded), or a non-negative number. */
export function isBudgetText(text: string): boolean {
  const t = text.trim();
  return t === "" || Number(t) >= 0;
}

/** The unit that follows a budget box: the reader's currency, and the period the cap covers. */
export function unitLabel(currency: Currency, strings: Strings): string {
  return strings.company.budgetUnit(CURRENCY_SYMBOL[currency]);
}
