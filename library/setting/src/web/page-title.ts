/**
 * A page's name in Settings: the sidebar's, the page's top, a sub-page's trail and the search say
 * the same one. A member's page is named by what it holds for them (no users, no backup).
 */
import {
  NEW_SETTINGS,
  isSettingsPage,
  type SettingsCategoryKey,
  type SettingsPageKey,
  type Strings,
} from "@prismshadow/penguin-web/internal";

/** An old category's name, null for a page that never was one. */
export function oldTitle(d: Strings, category: SettingsCategoryKey): string | null {
  const titles: Partial<Record<string, { title: string }>> = d.settingsPage.categories;
  return titles[category]?.title ?? null;
}

export function pageTitle(d: Strings, category: SettingsCategoryKey, isAdmin: boolean): string {
  if (NEW_SETTINGS || oldTitle(d, category) === null) {
    if (isSettingsPage(category)) {
      const member: Partial<Record<SettingsPageKey, string>> = d.settingsPage.memberPages;
      return (isAdmin ? undefined : member[category]) ?? d.settingsPage.pages[category];
    }
    // A plugin's options are a page of their own under the App Center.
    if (category === "plugins") return d.nav.plugins;
  }
  return oldTitle(d, category) ?? category;
}
