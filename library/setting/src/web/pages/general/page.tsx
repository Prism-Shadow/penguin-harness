/** Settings › General & updates: the language, the desktop app on this computer, and the version. */
import { isDesktopShellWindow } from "@prismshadow/penguin-web/internal";
import { AboutPage } from "../../about-page";
import { DevicePage } from "../../device-page";
import { LanguageCard } from "../../general-page";
import type { PageProps } from "../page";

export function GeneralPage({ model }: PageProps) {
  return (
    <>
      <LanguageCard />
      {isDesktopShellWindow(model.viewer) && <DevicePage />}
      <AboutPage />
    </>
  );
}
