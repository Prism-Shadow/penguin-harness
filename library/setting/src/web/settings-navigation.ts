/**
 * What a page of Settings gets from the route: moving to another page (`has` says whether this viewer
 * has it, so no link to a missing page is drawn), and the rooms around the page: `trail` and
 * `actions` at the ends of its top bar, `foot` under its scroller. None outside Settings.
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
