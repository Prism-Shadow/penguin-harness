/** The page's own texts, zh and en; what the pages share is `S.settingsPage`. Read as `T` at render time. */
import { defineStrings } from "@prismshadow/penguin-web-plugin";

const zh = {
  company: {
    everyone: "为所有人开放",
    mine: "在我的账户菜单里显示",
    mineHint: "只对你：账户菜单的「工作模式」里多一项「公司」；关闭后组织照常运转。",
  },
};

const en: typeof zh = {
  company: {
    everyone: "Open to everyone",
    mine: "Show in my account menu",
    mineHint:
      "Only you: adds Company to Work mode in your account menu. Organizations keep running when it is off.",
  },
};

/** Both languages, for the search (search.ts). */
export const TEXTS = { zh, en };

export const T = defineStrings(TEXTS);
