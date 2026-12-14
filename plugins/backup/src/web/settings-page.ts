/**
 * The Backup & move page of the Settings dialog (`SettingsModule.sections`): Server › Backup &
 * move, the whole install backed up into one file and restored from one (backup-section.tsx).
 */
import type { SettingsSectionCode } from "@prismshadow/penguin-web-plugin";
import { BackupSection } from "./backup-section";
import { S } from "./strings";

export const backupSettingsPage: SettingsSectionCode = {
  label: () => S.backup.title,
  info: () => S.backup.info,
  Body: BackupSection,
};
