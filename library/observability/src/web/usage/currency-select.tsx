/**
 * The currency every price in the app shows in, chosen where the totals are: an account preference,
 * applied at once, everywhere a price is on screen (state/theme.tsx; amounts are stored in US
 * dollars). `/usage#currency` lands on it: it comes into view with the focus and is ringed for a
 * moment.
 */
import { useEffect, useRef } from "react";
import { useLocation } from "react-router";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@prismshadow/penguin-kit";
import { S, useLocale, useTheme, type CurrencyPref } from "@prismshadow/penguin-web/internal";

const HASH = "#currency";
/** How long the control an address named stays ringed. */
const LIT_MS = 1600;

/** Focuses the control once per history entry that names it. */
function useLanding() {
  const { hash, key } = useLocation();
  const trigger = useRef<HTMLButtonElement>(null);
  const landed = useRef<string | null>(null);
  useEffect(() => {
    const el = trigger.current;
    if (hash !== HASH || el === null || landed.current === key) return;
    landed.current = key;
    el.scrollIntoView({ block: "nearest" });
    el.focus({ preventScroll: true });
    // A mark of its own: focus given by script after a press with the mouse draws no ring.
    el.setAttribute("data-highlight", "");
    const unlit = window.setTimeout(() => el.removeAttribute("data-highlight"), LIT_MS);
    return () => {
      clearTimeout(unlit);
      el.removeAttribute("data-highlight");
    };
  }, [hash, key]);
  return trigger;
}

export function CurrencySelect() {
  const { currencyPref, setCurrency } = useTheme();
  const { locale } = useLocale();
  const trigger = useLanding();
  const items: { value: CurrencyPref; label: string }[] = [
    { value: "USD", label: S.models.currencyUsd },
    { value: "CNY", label: S.models.currencyCny },
    { value: "language", label: S.usage.currencyByLanguage(locale === "zh" ? "¥" : "$") },
  ];
  return (
    <Select
      items={items}
      value={currencyPref}
      onValueChange={(next) => {
        if (next !== null) setCurrency(next);
      }}
    >
      <SelectTrigger
        ref={trigger}
        size="sm"
        aria-label={S.models.currency}
        className="w-36 data-highlight:ring-2 data-highlight:ring-ring max-sm:flex-1"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end" alignItemWithTrigger={false}>
        <SelectGroup>
          <SelectLabel className="max-w-56 text-pretty">{S.usage.currencyInfo}</SelectLabel>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
