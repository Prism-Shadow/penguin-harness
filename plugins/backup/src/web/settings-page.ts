/**
 * The Backup & move page of the Settings dialog (`SettingsModule.sections`): Server › Backup &
 * move, each part backed up as a download and restored from a file (backup-section.tsx).
 */
import type { SettingsSectionCode } from "@prismshadow/penguin-web-plugin";
import { BackupSection } from "./backup-section";
import { BACKUP_SCOPES } from "../types";
import { S, bilingual } from "./strings";

export const backupSettingsPage: SettingsSectionCode = {
  label: () => S.backup.title,
  info: () => S.backup.info,
  Body: BackupSection,
  search: BACKUP_SCOPES.map((scope) => ({
    label: bilingual((d) => d.backup.rows[scope].title),
    anchor: `backup-${scope}`,
    also: ["backup", "restore", "export", "备份", "恢复", "导出"],
  })),
};
