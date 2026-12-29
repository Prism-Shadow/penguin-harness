/** Settings › Appearance: how the app looks, for this person. */
import { AppearancePage as AppearanceCards, THEME_PACKS_PAGE } from "../../appearance-page";
import { CUSTOMIZE_PAGE } from "../../own-theme-rows";
import { CustomizeSubPage, ThemePacksSubPage } from "../sub-pages";
import type { PageProps } from "../page";

/** Its sub-pages: one's own theme, and the server's theme packs. */
export const SUB_PAGES: readonly string[] = [CUSTOMIZE_PAGE, THEME_PACKS_PAGE];

export function AppearancePage() {
  return <AppearanceCards />;
}

export function AppearanceSubPage({ sub }: PageProps) {
  return sub[0] === CUSTOMIZE_PAGE ? <CustomizeSubPage /> : <ThemePacksSubPage />;
}
