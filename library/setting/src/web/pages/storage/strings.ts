/** The page's own texts, zh and en; what the pages share is `S.settingsPage`. Read as `T` at render time. */
import { defineStrings } from "@prismshadow/penguin-web-plugin";

const zh = {
  /** The fold over the storage plugin's second part. */
  byProject: "按 Project 和文件夹看",
};

const en: typeof zh = {
  byProject: "By Project and folder",
};

export const T = defineStrings({ zh, en });
