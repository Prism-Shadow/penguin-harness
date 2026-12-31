/**
 * The cards of an open folder: its apps, up to three across. A two-app folder is two columns wide,
 * so the panel (app-tile.tsx `FolderCard`), which takes its width from them, is never wider than
 * its apps.
 *
 * The apps inside drag like the grid's: beside one another to reorder the folder, and out onto
 * anything outside the panel to take one out of the folder, where it lands right after the folder
 * in the grid (tile-drag.ts). Renaming is in the folder's menu.
 */
import type { CSSProperties, ReactNode } from "react";
import { DestinationGrid } from "@prismshadow/penguin-kit";
import type { GridFolder } from "./arrangement";
import { PANEL_COLUMNS } from "./app-tile";

export function FolderPanel({ folder, children }: { folder: GridFolder; children: ReactNode }) {
  return (
    <DestinationGrid
      aria-label={folder.name}
      className={PANEL_COLUMNS}
      style={
        {
          "--cols": Math.max(1, Math.min(folder.apps.length, 3)),
          "--cols-sm": Math.max(1, Math.min(folder.apps.length, 2)),
        } as CSSProperties
      }
    >
      {children}
    </DestinationGrid>
  );
}
