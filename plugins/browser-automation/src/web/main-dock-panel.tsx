import { GlobeIcon } from "lucide-react";
import { S } from "./strings";
import { isBrowserOffered, subscribeBrowser } from "./browser-store";
import { BuiltinBrowserPanel } from "./browser-panel";

export const mainPanelDefinition = {
  id: "builtin-browser",
  label: () => S.builtinBrowser.panelTitle,
  icon: GlobeIcon,
  order: 70,
  lead: true,
  availableFromAppCenter: ({ isAdmin }: { isAdmin: boolean }) => isAdmin,
  offered: isBrowserOffered,
  subscribeOffered: subscribeBrowser,
  Body: BuiltinBrowserPanel,
};
