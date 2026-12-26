/**
 * Settings › General & updates: the language and, in the desktop app's own window, what belongs to
 * the app on this computer, a row for each page that a module contributed without saying where,
 * then the version with its update, notes, links and licences.
 */
import { S, isDesktopShellWindow } from "@prismshadow/penguin-web/internal";
import { AboutPage } from "../../about-page";
import { CliRow, TrayIconRow, useCliOffer } from "../../desktop-rows";
import { LanguageRow } from "../../language-row";
import { StandaloneCard } from "../../plugins-pages";
import { SettingsCard } from "../../settings-kit";
import type { PageProps } from "../page";
import { T } from "./strings";

/** The desktop app's card: the command's row comes last, so it moves nothing in the card. */
function DesktopCard() {
  const cli = useCliOffer();
  return (
    <SettingsCard title={T.app} footnote={S.settingsPage.closeToTrayNote}>
      <LanguageRow />
      <TrayIconRow />
      {cli !== null && <CliRow offer={cli} />}
    </SettingsCard>
  );
}

export function GeneralPage({ model }: PageProps) {
  return (
    <>
      {isDesktopShellWindow(model.viewer) ? (
        <DesktopCard />
      ) : (
        <SettingsCard title={T.app}>
          <LanguageRow />
        </SettingsCard>
      )}
      <StandaloneCard model={model} />
      <AboutPage />
    </>
  );
}
