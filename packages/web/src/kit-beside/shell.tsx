/**
 * A route that brings its own sidebar (lib/route-sidebar.tsx) is drawn with the kit, and the kit's
 * sidebar and page read their shell's state from it. The shell around them is still penguin-ui's, so
 * it is told to them here: the column at the shell's width, the folded one as icons, the page beside.
 */
import { useEffect, type ComponentType, type ReactNode } from "react";
import {
  Button,
  SidebarColumn,
  SidebarProvider,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { PanelLeftCloseIcon, PanelLeftOpenIcon } from "lucide-react";
import { S } from "../lib/strings";
import { useRouteSidebar } from "../lib/route-sidebar";
import { runCommand } from "../lib/shortcuts/dispatcher";
import type { SidebarColumnProps, SidebarRailProps } from "../web-app/sidebar/iface";

const never = () => undefined;

/** The rail's search was pressed: the column that takes its place starts in the field. */
let searchPressed = false;

/** A page that reads the kit's sidebar, on the old shell. */
export function inKitShell<P extends object>(Page: ComponentType<P>): ComponentType<P> {
  return function InKitShell(props: P) {
    return (
      <SidebarProvider keyboardShortcut={false} className="style-penguin h-full min-h-0">
        <div className="h-full min-h-0 w-full min-w-0">
          <Page {...props} />
        </div>
      </SidebarProvider>
    );
  };
}

function FoldButton({
  label,
  onClick,
  icon,
}: {
  label: string;
  onClick: () => void;
  icon: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick}>
            {icon}
          </Button>
        }
      />
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

/** The app's column, or the route's in its place. */
export function withRouteColumn(
  Own: ComponentType<SidebarColumnProps>,
): ComponentType<SidebarColumnProps> {
  return function RouteAwareColumn(props: SidebarColumnProps) {
    const Column = useRouteSidebar()?.Column;
    useEffect(() => {
      if (searchPressed)
        document.querySelector<HTMLElement>(`[data-slot="sidebar-search"] input`)?.focus();
      searchPressed = false;
    }, []);
    if (Column === undefined) return <Own {...props} />;
    return (
      <SidebarProvider
        open
        onOpenChange={never}
        keyboardShortcut={false}
        className="style-penguin h-full min-h-0 flex-col bg-transparent pt-2 text-sidebar-foreground"
      >
        {props.onCollapse && (
          <div className="flex shrink-0 px-2 pb-1">
            <FoldButton
              label={S.nav.collapseSidebar}
              onClick={props.onCollapse}
              icon={<PanelLeftCloseIcon />}
            />
          </div>
        )}
        <Column {...props} />
      </SidebarProvider>
    );
  };
}

/** The app's rail, or the route's column folded to its icons. */
export function withRouteRail(
  Own: ComponentType<SidebarRailProps>,
): ComponentType<SidebarRailProps> {
  return function RouteAwareRail({ onExpand }: SidebarRailProps) {
    const Column = useRouteSidebar()?.Column;
    if (Column === undefined) return <Own {...(onExpand ? { onExpand } : {})} />;
    return (
      <SidebarProvider
        open={false}
        onOpenChange={(open) => {
          if (!open) return;
          searchPressed = true;
          runCommand("sidebar.toggle");
        }}
        keyboardShortcut={false}
        className="style-penguin h-full min-h-0 flex-col items-center overflow-hidden bg-transparent pt-2 text-sidebar-foreground"
      >
        {onExpand && (
          <FoldButton label={S.nav.expandSidebar} onClick={onExpand} icon={<PanelLeftOpenIcon />} />
        )}
        {/* As wide as the kit folds its sidebar: an icon and the list's margins. */}
        <SidebarColumn className="w-10.5">
          <Column />
        </SidebarColumn>
      </SidebarProvider>
    );
  };
}
