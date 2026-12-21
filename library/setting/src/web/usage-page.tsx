/**
 * Settings › Usage & costs: the currency prices are shown in (an account preference, applied at
 * once; amounts are always stored in US dollars), and the way to the Cost Center, where the usage
 * itself is.
 */
import { S, useTheme, type Currency } from "@prismshadow/penguin-web/internal";
import { SettingsCard, SettingsLinkRow, SettingsSelectRow } from "./settings-kit";

export function UsagePage() {
  const { currency, setCurrency } = useTheme();
  return (
    <>
      <SettingsCard footnote={S.settings.currencyInfo}>
        <SettingsSelectRow<Currency>
          anchor="currency"
          label={S.models.currency}
          value={currency}
          options={[
            { value: "USD", label: S.models.currencyUsd },
            { value: "CNY", label: S.models.currencyCny },
          ]}
          onChange={setCurrency}
        />
      </SettingsCard>
      <SettingsCard>
        <SettingsLinkRow anchor="cost-center" label={S.nav.usage} to="/usage" />
      </SettingsCard>
    </>
  );
}
