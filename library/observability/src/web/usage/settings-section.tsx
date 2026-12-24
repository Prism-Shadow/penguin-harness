/**
 * The Cost Center's overview under the currency row of Settings › Usage & costs
 * (`SettingsModule.sections`). Where Settings has no such page, its entry leads to the Cost Center
 * itself (lib/settings-map.ts), so nothing is drawn here.
 */
import { NEW_SETTINGS, S } from "@prismshadow/penguin-web/internal";
import { UsageOverview } from "./usage-page";

function UsageInSettings() {
  if (NEW_SETTINGS) return null;
  return (
    <div className="@container/main flex min-w-0 flex-col gap-4 md:gap-6">
      <UsageOverview currencyRow />
    </div>
  );
}

export const usageSettingsPage = {
  label: () => S.usage.title,
  Body: UsageInSettings,
};
