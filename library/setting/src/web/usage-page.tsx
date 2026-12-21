/**
 * Settings › Usage & costs: the currency prices are shown in (an account preference, applied at
 * once; amounts are always stored in US dollars), and the way to the Cost Center, where the usage
 * itself is.
 */
import { S, useTheme, type Currency } from "@prismshadow/penguin-web/internal";
import { ChartBarIcon, CoinsIcon } from "kubai-icons-react/line";
import { SettingsCard, SettingsLinkRow, SettingsSelectRow } from "./settings-kit";

export function UsagePage() {
  const { currency, setCurrency } = useTheme();
  return (
    <SettingsCard title={S.settingsPage.sections.costs}>
      <SettingsSelectRow<Currency>
        anchor="currency"
        icon={CoinsIcon}
        label={S.models.currency}
        description={S.settings.currencyInfo}
        value={currency}
        options={[
          { value: "USD", label: S.models.currencyUsd },
          { value: "CNY", label: S.models.currencyCny },
        ]}
        onChange={setCurrency}
      />
      <SettingsLinkRow
        anchor="cost-center"
        icon={ChartBarIcon}
        label={S.nav.usage}
        description={S.settingsPage.hints.costCenter}
        action={S.settingsPage.open}
        to="/usage"
      />
    </SettingsCard>
  );
}
