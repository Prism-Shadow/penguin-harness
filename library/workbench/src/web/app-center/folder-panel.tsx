/**
 * An open folder's body: its apps, three across, inside the folder tile's kit Popover
 * (app-tile.tsx `FolderTile`), which places it beside the folder's icon and closes it on Esc or a
 * press outside, handing focus back to the folder's tile; a press on another folder switches
 * folders instead. Renaming is in the folder tile's menu.
 *
 * The apps inside drag like the grid's: beside one another to reorder the folder, and out onto
 * anything outside the panel to take one out of the folder (it lands right after the folder in
 * the grid). While an app of this folder is being dragged, the window hears the drag over anything
 * outside the panel in the capture phase, before a home tile could read it as a drop into that
 * tile. A drop on a tile inside the panel never gets that far: the panel stops it.
 */
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import type { GridFolder } from "./arrangement";

export function FolderPanel({
  folder,
  draggingOut,
  onTakeOut,
  children,
}: {
  folder: GridFolder;
  /** An app of this folder is being dragged: a drop outside the panel takes it out. */
  draggingOut: boolean;
  onTakeOut: () => void;
  /** The folder's tiles. */
  children: ReactNode;
}) {
  const panel = useRef<HTMLUListElement>(null);
  const takeOut = useRef(onTakeOut);
  useLayoutEffect(() => {
    takeOut.current = onTakeOut;
  });

  useEffect(() => {
    if (!draggingOut) return;
    const outside = (event: DragEvent) => {
      if (panel.current?.contains(event.target as Node)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      if (event.type === "drop") takeOut.current();
    };
    window.addEventListener("dragover", outside, true);
    window.addEventListener("drop", outside, true);
    return () => {
      window.removeEventListener("dragover", outside, true);
      window.removeEventListener("drop", outside, true);
    };
  }, [draggingOut]);

  return (
    <ul
      ref={panel}
      aria-label={folder.name}
      // Its own context-menu target, so a right-click on its empty space is not the grid's.
      data-context-menu
      className="grid grid-cols-3 gap-1"
      onDragOver={(event) => event.stopPropagation()}
      onDrop={(event) => event.stopPropagation()}
    >
      {children}
    </ul>
  );
}
