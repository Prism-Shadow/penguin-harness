/**
 * Moving between the pages of Settings from inside one: the route provides it, and a page that
 * links to another (a sandbox backend's line linking to its plugin's page) reads it. `open` goes
 * the way the sidebar does — through the unsaved-changes guard — and `has` says whether this
 * viewer has that page at all, so a link to a page they do not have is never drawn. Outside
 * Settings there is none, and such links are not drawn either.
 *
 * `trail` is where a sub-page says where it is (settings-trail.tsx): the category it is under, and
 * the room the pane's top bar keeps for it, once that is on screen. `actions` is the bar's other
 * end, for what acts on the whole page. `foot` is the room under the
 * page's scroller, for what a contributed page keeps in reach (`SettingsPageProps.foot`).
 */
import { createContext, useContext } from "react";
import type { SettingsCategoryKey } from "@prismshadow/penguin-web/internal";

export interface SettingsNavigation {
  open(key: string): void;
  has(key: string): boolean;
  trail: { category: SettingsCategoryKey; slot: HTMLElement | null };
  actions: HTMLElement | null;
  foot: HTMLElement | null;
}

const SettingsNavigationContext = createContext<SettingsNavigation | null>(null);

export const SettingsNavigationProvider = SettingsNavigationContext.Provider;

export function useSettingsNavigation(): SettingsNavigation | null {
  return useContext(SettingsNavigationContext);
}
