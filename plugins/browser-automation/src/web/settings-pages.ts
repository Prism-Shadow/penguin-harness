/**
 * What the agent browser adds to Settings (`SettingsModule.sections`): on Agent access the user's own
 * choices and paired Chromes (browser-access-section.tsx) and, for an administrator, the switch over
 * every user's Chrome (chrome-extension-section.tsx); on Chat & notifications, where a link opens.
 */
import type { SettingsSectionCode } from "@prismshadow/penguin-web-plugin";
import { BrowserAccessSection } from "./browser-access-section";
import { BrowserLinksSection } from "./browser-links-section";
import { ChromeExtensionSection } from "./chrome-extension-section";
import { browserState } from "./browser-store";
import { S, bilingual } from "./strings";

/** Settings › Agent access: what a person has for themselves. */
export const browserAccessSettingsPage: SettingsSectionCode = {
  label: () => S.settings.browserTitle,
  Body: BrowserAccessSection,
  search: [
    {
      label: bilingual((d) => d.browserSettings.backend),
      anchor: "agent-browser",
      also: ["chrome", "browser", "agent", "浏览器"],
      // A choice only where there is a built-in browser to choose.
      shown: () => browserState().supported,
    },
    {
      label: bilingual((d) => d.browserSettings.allowWhileDriving),
      anchor: "browser-input",
      also: ["mouse", "keyboard", "click", "鼠标", "键盘", "点击"],
    },
    {
      label: bilingual((d) => d.browserSettings.paired),
      anchor: "browser-paired",
      also: ["chrome", "extension", "pair", "connect", "扩展", "配对", "连接"],
    },
  ],
};

/** What the switch means is its row's description, so the page carries no `info` line of its own. */
export const chromeExtensionSettingsPage: SettingsSectionCode = {
  label: () => S.settings.chromeExtensionTitle,
  Body: ChromeExtensionSection,
  search: [
    {
      label: bilingual((d) => d.browserSettings.allow),
      anchor: "chrome-extension",
      also: ["chrome", "extension", "扩展"],
    },
  ],
};

/** Settings › Chat & notifications: where a conversation's web links open (the desktop app only). */
export const browserLinksSettingsPage: SettingsSectionCode = {
  label: () => S.browserSettings.links,
  Body: BrowserLinksSection,
  search: [
    {
      label: bilingual((d) => d.browserSettings.links),
      anchor: "browser-links",
      also: ["link", "open", "链接", "打开"],
      // On the page only where this window shows the built-in browser and the user drives it.
      shown: () => browserState().supported && browserState().backend === "builtin",
    },
  ],
};
