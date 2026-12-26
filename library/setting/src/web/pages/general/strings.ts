/** The page's own texts, zh and en; what the pages share is `S.settingsPage`. Read as `T` at render time. */
import { defineStrings } from "@prismshadow/penguin-web-plugin";

const zh = {
  /** The first card: the language and what belongs to the app on this computer. */
  app: "应用",
};

const en: typeof zh = {
  app: "App",
};

export const T = defineStrings({ zh, en });
