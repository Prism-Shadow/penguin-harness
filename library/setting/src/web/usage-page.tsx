/**
 * Settings › Usage & costs: the currency prices are shown in (an account preference, applied at
 * once; amounts are always stored in US dollars). "Follow language" is the choice of who never made
 * one: each device then shows the currency of its own interface language. The usage itself stands
 * under it, the Cost Center's own overview, which its module contributes (`SettingsModule.sections`).
 */
import { S, useTheme, type CurrencyPref } from "@prismshadow/penguin-web/internal";
import { CoinsIcon } from "kubai-icons-react/line";
import { SettingsCard, SettingsSelectRow } from "./settings-kit";

export function UsagePage() {
  const { currencyPref, setCurrency } = useTheme();
  return (
    <SettingsCard title={S.settingsPage.sections.costs}>
      <SettingsSelectRow<CurrencyPref>
        anchor="currency"
        icon={CoinsIcon}
        label={S.models.currency}
        description={S.settings.currencyInfo}
        value={currencyPref}
        options={[
          { value: "USD", label: S.models.currencyUsd },
          { value: "CNY", label: S.models.currencyCny },
          { value: "language", label: S.settings.currencyFollowLanguage },
        ]}
        onChange={setCurrency}
      />
    </SettingsCard>
  );
}
