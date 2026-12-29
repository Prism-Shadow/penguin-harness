/** Sub-pages the host has itself, each with its top; the pages of Settings place them. */
import { S } from "@prismshadow/penguin-web/internal";
import { ArchivedSessionsSection } from "../archived-sessions-section";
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
