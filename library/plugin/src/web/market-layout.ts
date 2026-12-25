/**
 * Which view the plugin market shows: the list (the default) or the cover cards (06 「插件库页」,
 * 2026-12-08). A preference of the account, so a choice made in one browser is the view another
 * opens on after its next sign-in or reload: the account's `ui_prefs.pluginsLayout`, cached in this
 * browser under `penguin.pluginsLayout` for the page's first render (lib/account-sync).
 */
import { useEffect, useState } from "react";
import type { ShowcaseLayout } from "@prismshadow/penguin-ui";
import {
  PLUGINS_LAYOUT_KEY,
  subscribeAccountApplied,
  writeCached,
} from "@prismshadow/penguin-web/internal";

/** The cached view; anything but an explicit "cards" — absent, unknown, unreadable — is the list. */
export function readMarketLayout(storage?: Pick<Storage, "getItem">): ShowcaseLayout {
  try {
    return (storage ?? localStorage).getItem(PLUGINS_LAYOUT_KEY) === "cards" ? "cards" : "list";
  } catch {
    return "list";
  }
}

/**
 * The market's view and the switch's setter. A choice is cached here and carried to the account;
 * when the account's values replace the cache (a sign-in, another browser's choice on reload), the
 * view follows.
 */
export function useMarketLayout(): readonly [ShowcaseLayout, (next: ShowcaseLayout) => void] {
  const [layout, setLayout] = useState<ShowcaseLayout>(() => readMarketLayout());
  useEffect(() => subscribeAccountApplied(() => setLayout(readMarketLayout())), []);
  const chooseLayout = (next: ShowcaseLayout) => {
    setLayout(next);
    try {
      writeCached(PLUGINS_LAYOUT_KEY, next);
    } catch {
      // Storage refused: the choice holds for this visit and is not kept.
    }
  };
  return [layout, chooseLayout] as const;
}
