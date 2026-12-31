/** The page's own texts, zh and en; what the pages share is `S.settingsPage`. Read as `T` at render time. */
import { defineStrings } from "@prismshadow/penguin-web-plugin";

const zh = {
  /** What is under "More". */
  more: "终端主题、主题包",
};

const en: typeof zh = {
  more: "Terminal theme, theme packs",
};

export const T = defineStrings({ zh, en });
