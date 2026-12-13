import { GlobeIcon } from "lucide-react";
// The dock's `glyph` is still path data (the dock contract's); `icon` is the kit's for it.
import { ICONS } from "@prismshadow/penguin-ui";
import { S } from "./strings";
import { isBrowserOffered, subscribeBrowser } from "./browser-store";
import { BuiltinBrowserPanel } from "./browser-panel";

export const mainPanelDefinition = {
  id: "builtin-browser",
  label: () => S.builtinBrowser.panelTitle,
  glyph: ICONS.globe,
  icon: GlobeIcon,
  order: 70,
  lead: true,
  availableFromAppCenter: ({ isAdmin }: { isAdmin: boolean }) => isAdmin,
  offered: isBrowserOffered,
  subscribeOffered: subscribeBrowser,
  Body: BuiltinBrowserPanel,
};
