import { GlobeIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { useWindowShown } from "@prismshadow/penguin-ui";
import { S } from "./strings";
import { isBrowserOffered, subscribeBrowser } from "./browser-store";
import { BuiltinBrowserPanel } from "./browser-panel";

type PanelProps = ComponentProps<typeof BuiltinBrowserPanel>;

/**
 * The panel, in the box that brings the kit's look with it. A window behind another one stays
 * mounted, but its page is laid over it from outside: the panel is not the one on screen then.
 */
function Body(props: PanelProps) {
  const windowShown = useWindowShown();
  return (
    <div className="style-penguin h-full min-h-0">
      <BuiltinBrowserPanel {...props} active={props.active && windowShown} />
    </div>
  );
}

export const mainPanelDefinition = {
  id: "builtin-browser",
  label: () => S.builtinBrowser.panelTitle,
  icon: GlobeIcon,
  order: 70,
  lead: true,
  availableFromAppCenter: ({ isAdmin }: { isAdmin: boolean }) => isAdmin,
  offered: isBrowserOffered,
  subscribeOffered: subscribeBrowser,
  Body,
};
