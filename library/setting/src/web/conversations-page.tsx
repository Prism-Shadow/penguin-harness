/**
 * Settings › Conversations & storage: Trace import, and the archived chats (a sub-page, since the
 * list is a browser of its own). While the storage plugin is installed, its part of the page has the
 * archived chats' row among the ways to make room, so the row is drawn here only without it.
 */
import { S, settingsPath } from "@prismshadow/penguin-web/internal";
import { ArchiveIcon } from "kubai-icons-react/line";
import { SettingsCard, SettingsLinkRow } from "./settings-kit";
import { contributedVisible, useSettingsModel } from "./settings-model";
import { TraceImportCard } from "./trace-import-row";

export function ArchivedCard() {
  return (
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
  );
}

export function ConversationsPage() {
  const { contributed, viewer } = useSettingsModel();
  const storage = contributed.some(
    (s) => s.data.key === "storage" && contributedVisible(s, viewer),
  );
  return (
    <>
      {!storage && <ArchivedCard />}
      <TraceImportCard />
    </>
  );
}
