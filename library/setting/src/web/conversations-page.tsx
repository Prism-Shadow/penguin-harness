/**
 * Settings › Conversations & storage: the conversations not in the sidebar (a sub-page, since the
 * list is a browser of its own), Trace import, and — while the storage plugin is installed — the
 * space this server's data takes and its cleanup, which the plugin draws after these cards.
 */
import { S, settingsPath } from "@prismshadow/penguin-web/internal";
import { ArchiveIcon } from "kubai-icons-react/line";
import { SettingsCard, SettingsLinkRow } from "./settings-kit";
import { TraceImportCard } from "./trace-import-row";

export function ConversationsPage() {
  return (
    <>
      <SettingsCard title={S.settingsPage.sections.conversations}>
        <SettingsLinkRow
          anchor="archived"
          icon={ArchiveIcon}
          label={S.settings.archivedTitle}
          description={S.settings.archivedInfo}
          action={S.settingsPage.open}
          to={settingsPath({ category: "conversations", sub: ["archived"] })}
        />
      </SettingsCard>
      <TraceImportCard />
    </>
  );
}
