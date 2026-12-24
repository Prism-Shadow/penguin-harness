/** Sub-pages the host has itself, each with its top; the pages of Settings place them. */
import { S } from "@prismshadow/penguin-web/internal";
import { ArchivedSessionsSection } from "../archived-sessions-section";
import { OwnThemePage } from "../own-theme-page";
import { SubPageHero } from "../settings-heroes";
import { ThemePacksSection } from "../theme-packs-section";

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

export function ThemePacksSubPage() {
  return (
    <>
      <SubPageHero
        icon="theme-packs"
        title={S.settings.themePacks.title}
        description={S.settingsPage.scopeServer}
      />
      <ThemePacksSection />
    </>
  );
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
