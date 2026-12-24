/**
 * Settings in the search palette: the same rows the Settings sidebar's search finds
 * (settings-search-index.ts), in both languages and by pinyin initials, each opening its page at the row.
 * On the palette's Settings tab an empty field lists the categories this viewer has.
 */
import { useMemo } from "react";
import { useNavigate } from "react-router";
import {
  S,
  registerPaletteSource,
  settingsPath,
  type PaletteItem,
  type PaletteSource,
} from "@prismshadow/penguin-web/internal";
import { pageTitle } from "./page-title";
import { useSettingsModel } from "./settings-model";
import { ResultMark } from "./settings-result-mark";
import { useSettingsSearch } from "./settings-search-index";
import { PageIconMark } from "./settings-kit";

function useSettingsRows(
  text: string,
  onItsTab: boolean,
  ready: boolean,
): { items: readonly PaletteItem[]; available: true } {
  const model = useSettingsModel();
  const navigate = useNavigate();
  const search = useSettingsSearch(ready && text !== "");
  return useMemo(() => {
    // Before the panel's first frame is up: nothing searched, only that there are settings.
    if (!ready) return { items: [], available: true };
    if (text === "") {
      if (!onItsTab) return { items: [], available: true };
      return {
        available: true,
        items: model.categories.map((category): PaletteItem => ({
          id: `setting:category-${category}`,
          title: pageTitle(S, category, model.viewer.isAdmin),
          icon: <PageIconMark name={category} />,
          run: () => void navigate(settingsPath({ category })),
        })),
      };
    }
    return {
      available: true,
      items: search(text).map((result): PaletteItem => ({
        id: `setting:${result.row.id}`,
        title: result.label,
        ...(result.where !== undefined ? { detail: result.where } : {}),
        icon: <ResultMark row={result.row} />,
        // A screen outside Settings is offered as the app or page it is, when that is found too.
        ...(result.row.outside !== undefined ? { place: result.to } : {}),
        run: () => void navigate(result.to),
      })),
    };
  }, [model, search, navigate, text, onItsTab, ready]);
}

export const SETTINGS_PALETTE_SOURCE: PaletteSource = {
  id: "settings",
  tab: "settings",
  order: 70,
  // The Settings model and its index; they join after the panel's first frame.
  defer: true,
  heading: () => S.commandPalette.headings.settings,
  use: (query) => useSettingsRows(query.text, query.tab === "settings", query.ready),
};

/** Adds the Settings rows to the palette; returns the way to take them out. */
export function registerSettingsPaletteSource(): () => void {
  return registerPaletteSource(SETTINGS_PALETTE_SOURCE);
}
