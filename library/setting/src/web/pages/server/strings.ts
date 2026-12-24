/** The page's own texts, zh and en; what the pages share is `S.settingsPage`. Read as `T` at render time. */
import { defineStrings } from "@prismshadow/penguin-web-plugin";

const zh = {
  /** What the Advanced fold holds. */
  advancedHolds: "附件上限、终端和标签页上限、Git",
};

const en: typeof zh = {
  advancedHolds: "Attachment sizes, terminal and tab limits, Git",
};

export const T = defineStrings({ zh, en });
