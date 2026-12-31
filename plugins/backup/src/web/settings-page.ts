/**
 * The backup plugin's part of Settings › Storage & backup (`SettingsModule.sections`): the parts
 * chosen backed up as a download, and a restore from a file (backup-section.tsx).
 */
import type { SettingsSectionCode } from "@prismshadow/penguin-web-plugin";
import { BackupSection } from "./backup-section";
import { BACKUP_PARTS } from "../types";
import { S, bilingual } from "./strings";

export const backupSettingsPage: SettingsSectionCode = {
  label: () => S.backup.title,
  info: () => S.backup.info,
  Body: BackupSection,
  search: [
    {
      label: bilingual((d) => d.backup.title),
      also: ["backup", "export", "move", "migrate", "备份", "导出", "迁移"],
    },
    {
      label: bilingual((d) => d.backup.restore),
      anchor: "backup-restore",
      also: ["restore", "import", "move", "恢复", "还原", "迁移"],
    },
    ...BACKUP_PARTS.map((part) => ({
      label: bilingual((d) => d.backup.rows[part].title),
      anchor: `backup-${part}`,
      also: ["backup", "export", "备份", "导出"],
    })),
  ],
};
