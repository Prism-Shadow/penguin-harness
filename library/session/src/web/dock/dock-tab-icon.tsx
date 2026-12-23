/**
 * The icon that leads a dock tab: what the tab holds, as every other place draws it. A tool's tab
 * wears the tool's icon (`ToolIcon`), a docked Session tool's page its tool's, and the App Center,
 * whole or at one Agent's workbenches, the App Center's. A docked app's tab
 * wears the app's own, as its sidebar row and the App Center do (`TileIcon`), read from the app's
 * running window, for a system app from the installed ones, and for a tab a reload brought back,
 * whose app runs again once it is in front, from what the tab kept (`DockedPage.icon`). An app that
 * is none of these wears the default app icon.
 */
import type { ComponentType } from "react";
import {
  systemAppKey,
  useProjectIfAny,
  useRunningAppRecords,
  useSystemApps,
  type OpenPage,
} from "@prismshadow/penguin-web/internal";
import {
  TileIcon,
  systemShortcutsOf,
  type TileIconSource,
} from "@prismshadow/penguin-web/internal-hub";
import { ToolIcon } from "./tool-icon";

/** A tab's icon edge, in px: the tab's text line. */
const TAB_ICON_PX = 16;

export interface DockTabIconProps {
  /** The panel's kind, or the docked page's tool. */
  tool: string;
  /** The tool's line glyph, for one with no drawing. */
  glyph: ComponentType | undefined;
  /** The docked app's key (`<agent>/<workbench>`), when the tab holds an app. */
  appKey: string | null;
  /** The kind of the page the tab holds, when it holds one. */
  page?: OpenPage["kind"] | undefined;
  /** What the app's icon was drawn from when the tab was last in front. */
  kept?: TileIconSource | undefined;
}

export function DockTabIcon({ tool, glyph, appKey, page, kept }: DockTabIconProps) {
  if (page === "catalog" || page === "workbenches")
    return <ToolIcon id="app-center" size={TAB_ICON_PX} />;
  return appKey === null || glyph !== undefined ? (
    <ToolIcon id={tool} icon={glyph} size={TAB_ICON_PX} />
  ) : (
    <DockedAppIcon appKey={appKey} kept={kept} />
  );
}

function DockedAppIcon({ appKey, kept }: { appKey: string; kept: TileIconSource | undefined }) {
  const projectId = useProjectIfAny()?.currentProject?.projectId;
  const systems = useSystemApps();
  const running = useRunningAppRecords().find((record) => record.key === appKey);
  const shortcut =
    running?.shortcut ??
    (projectId === undefined
      ? undefined
      : systemShortcutsOf(systems, projectId).find(
          (candidate) => systemAppKey(candidate.workbenchId) === appKey,
        )) ??
    kept;
  return shortcut === undefined ? (
    <ToolIcon id={appKey} size={TAB_ICON_PX} />
  ) : (
    <TileIcon shortcut={shortcut} size={TAB_ICON_PX} />
  );
}
