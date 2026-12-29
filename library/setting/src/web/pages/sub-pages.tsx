/** Sub-pages the host has itself, each with its top; the pages of Settings place them. */
import { Navigate } from "react-router";
import { S, settingsPath } from "@prismshadow/penguin-web/internal";
import { ArchivedSessionsSection } from "../archived-sessions-section";
import { OwnThemePage } from "../own-theme-page";
import { SubPageHero } from "../settings-heroes";

export function ArchivedSubPage() {
  return (
    <>
      <SubPageHero
        icon="archived"
        title={S.settings.archivedTitle}
        description={S.settings.archivedInfo}
      />
      <ArchivedSessionsSection />
    </>
  );
}

/** The packs' old address: they are on the Appearance page now. */
export function ThemePacksSubPage() {
  return <Navigate replace to={settingsPath({ category: "appearance", anchor: "theme-packs" })} />;
}

export function CustomizeSubPage() {
  return (
    <>
      <SubPageHero
        icon="appearance"
        title={S.settings.customize.title}
        description={S.settings.customize.info}
      />
      <OwnThemePage />
    </>
  );
}
