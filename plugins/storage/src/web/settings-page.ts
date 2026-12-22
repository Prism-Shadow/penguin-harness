/**
 * What the plugin adds to Settings (`SettingsModule.sections`): Conversations & storage's part on
 * what the data root holds and the cleanup of what can be regenerated (storage-section.tsx), and
 * under it a page per review, where what is about to go is checked before it goes.
 */
import type { SettingsSectionCode } from "@prismshadow/penguin-web-plugin";
import { StorageCleanupReview } from "./storage-cleanup-dialog";
import { StorageSection, type StorageReview } from "./storage-section";
import { StorageAllChatsReview, StorageOldChatsReview } from "./storage-sessions-dialog";
import { S, bilingual } from "./strings";

const pages = {
  "temporary-files": {
    label: () => S.storage.cleanTemp,
    info: () => S.storage.cleanTempInfo,
    icon: "broom",
    Body: StorageCleanupReview,
  },
  "old-chats": {
    label: () => S.storage.cleanOld,
    info: () => S.storage.cleanOldHint,
    icon: "history",
    Body: StorageOldChatsReview,
  },
  "all-chats": {
    label: () => S.storage.manageSessions,
    info: () => S.storage.manageSessionsHint,
    icon: "messages",
    Body: StorageAllChatsReview,
  },
} satisfies Record<StorageReview, NonNullable<SettingsSectionCode["pages"]>[string]>;

export const storageSettingsPage: SettingsSectionCode = {
  label: () => S.storage.title,
  info: () => S.storage.info,
  Body: StorageSection,
  pages,
  search: [
    {
      label: bilingual((d) => d.storage.title),
      also: ["disk", "space", "usage", "磁盘", "空间", "占用", "容量"],
    },
    {
      label: bilingual((d) => d.storage.cleanTemp),
      page: "temporary-files",
      also: ["cache", "scratchpad", "workspace", "free up", "缓存", "草稿区", "工作区", "垃圾"],
    },
    {
      label: bilingual((d) => d.storage.cleanOld),
      page: "old-chats",
      also: ["delete", "archive", "sessions", "删除", "归档", "会话"],
    },
    {
      label: bilingual((d) => d.storage.manageSessions),
      page: "all-chats",
      also: ["delete", "sessions", "删除", "批量", "会话"],
    },
  ],
};
