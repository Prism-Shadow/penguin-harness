/** Prices as a form shows them: stored in USD a million Tokens, typed in the display currency. */

import { Input } from "@prismshadow/penguin-kit";
import { USD_TO_CNY, Currency } from "@prismshadow/penguin-web/internal";

/** Display currency follows the user setting (pricing is always stored in USD/million tokens; conversion happens only for display and input). */
export const CURRENCY_SYMBOL: Record<Currency, string> = { USD: "$", CNY: "¥" };

/** Trailing-zero-trimmed price storage value (keeps up to 6 decimal places, for USD persistence). */
function trimNum(v: number): string {
  if (!Number.isFinite(v)) return "0";
  return String(Math.round(v * 1e6) / 1e6);
}

/** Trailing-zero-trimmed input value (keeps up to 4 decimal places): absorbs floating-point noise from USD<->CNY(x7) round trips. The card prints prices through card-price.ts. */
function trim4(v: number): string {
  if (!Number.isFinite(v)) return "0";
  return String(Math.round(v * 1e4) / 1e4);
}

/** USD storage string -> input string in the selected currency (for edit-form initialization; empty value passes through). */
export function usdToInput(usdStr: string, currency: Currency): string {
  const t = usdStr.trim();
  if (!t) return "";
  const n = Number(t);
  if (!Number.isFinite(n)) return t;
  return currency === "CNY" ? trim4(n * USD_TO_CNY) : trim4(n);
}

/** Input string in the selected currency -> USD storage string (converted before submit; empty/invalid passes through). */
function inputToUsd(inputStr: string, currency: Currency): string {
  const t = inputStr.trim();
  if (!t) return "";
  const n = Number(t);
  if (!Number.isFinite(n)) return t;
  return currency === "CNY" ? trimNum(n / USD_TO_CNY) : trimNum(n);
}

/** Numeric input filter: context window keeps digits only. */
export function digitsOnly(v: string): string {
  return v.replace(/[^\d]/g, "");
}

/** Numeric input filter: pricing keeps digits and **at most one** decimal point. */
export function decimalOnly(v: string): string {
  const cleaned = v.replace(/[^\d.]/g, "");
  const i = cleaned.indexOf(".");
  return i === -1 ? cleaned : cleaned.slice(0, i + 1) + cleaned.slice(i + 1).replace(/\./g, "");
}

/**
 * The price to store: as typed, or the stored number itself while the field still shows it. The
 * field shows it rounded, and writing that back would be a price change, which cancels a promotion.
 */
export function priceToSubmit(
  formValue: string,
  storedUsd: string | undefined,
  currency: Currency,
): string {
  if (
    storedUsd !== undefined &&
    storedUsd !== "" &&
    formValue.trim() === usdToInput(storedUsd, currency)
  ) {
    return storedUsd;
  }
  return inputToUsd(formValue, currency);
}
