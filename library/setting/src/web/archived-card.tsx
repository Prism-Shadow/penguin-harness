/**
 * The way to the archived chats, a sub-page of Storage & backup. While the storage plugin is
 * installed, its part of the page has this row among the ways to make room.
 */
import { S, settingsPath } from "@prismshadow/penguin-web/internal";
import { ArchiveIcon } from "kubai-icons-react/line";
import { SettingsCard, SettingsLinkRow } from "./settings-kit";

export function ArchivedCard() {
  return (
    <SettingsCard title={S.settingsPage.sections.conversations}>
      <SettingsLinkRow
        anchor="archived"
        icon={ArchiveIcon}
        label={S.settings.archivedTitle}
        description={S.settings.archivedInfo}
        action={S.settingsPage.open}
        to={settingsPath({ category: "storage", sub: ["archived"] })}
      />
    </SettingsCard>
  );
}
