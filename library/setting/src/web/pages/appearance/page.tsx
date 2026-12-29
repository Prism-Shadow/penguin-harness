/** Settings › Appearance: how the app looks, for this person. */
import { AppearancePage as AppearanceCards, THEME_PACKS_PAGE } from "../../appearance-page";
import { ThemePacksSubPage } from "../sub-pages";
import type { PageProps } from "../page";

/** Its sub-pages: the server's theme packs. */
export const SUB_PAGES: readonly string[] = [THEME_PACKS_PAGE];

export function AppearancePage() {
  return <AppearanceCards />;
}

export function AppearanceSubPage(_props: PageProps) {
  return <ThemePacksSubPage />;
}
