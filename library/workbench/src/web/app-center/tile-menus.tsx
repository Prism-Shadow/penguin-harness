/**
 * What the App Center's context menus hold: an app tile's, a folder tile's, and the grid's own
 * for its empty space. Every arrangement the pointer makes by dragging is here too, so the
 * keyboard (Shift+F10, the ContextMenu key) and touch (press and hold) reach all of it: "Move
 * to…" opens the new-folder dialog with the app picked, or puts it into an existing folder, and forward / backward step an item through the grid or its folder.
 * The empty space's menu opens the new-folder dialog too. A workbench's menu also carries the
 * App Center visibility action. System tiles can be opened and arranged. An iframe system app also offers full screen.
 *
 * "Move to…" opens a second page in the same menu rather than a submenu, which a phone has no
 * room for: Back returns to the first page, and focus moves to the first row of whichever page
 * is shown.
 */
import { useEffect, useRef, useState } from "react";
import { FOCUSABLE_SELECTOR, ICONS } from "@prismshadow/penguin-ui";
import { ChevronRightIcon } from "@prismshadow/penguin-ui/icons";
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  ICON_SIZE,
} from "@prismshadow/penguin-ui/primitives";
import { S } from "@prismshadow/penguin-web/internal";
import {
  canStep,
  folderOf,
  moveIntoFolder,
  stepItem,
  takeOutOfFolder,
  type GridApp,
  type GridFolder,
  type GridItem,
} from "./arrangement";

/** What the menus act through: the grid as shown, and the page's own actions. */
export interface GridActions {
  grid: readonly GridItem[];
  /** The viewer has an arrangement of their own, so restoring the default does something. */
  customized: boolean;
  /** Shows a new arrangement and stores it. */
  arrange: (next: GridItem[]) => void;
  open: (app: GridApp) => void;
  /** The app is running, its window minimized: Open brings that window back, even mid-build. */
  isRunning: (app: GridApp) => boolean;
  openFullScreen: (app: GridApp) => void;
  showError: (app: GridApp) => void;
  viewInSettings: (app: GridApp) => void;
  removeFromAppCenter: (app: GridApp) => void;
  openFolder: (folder: GridFolder) => void;
  /** Opens the new-folder dialog, with this app picked (null: none). */
  newFolder: (picked: GridApp | null) => void;
  renameFolder: (folder: GridFolder) => void;
  dissolveFolder: (folder: GridFolder) => void;
  restoreDefault: () => void;
}

/** A row that runs an action: the menu closes first, handing focus back to the tile. */
function act(close: () => void, run: () => void): () => void {
  return () => {
    close();
    run();
  };
}

function StepRows({ id, actions, close }: { id: string; actions: GridActions; close: () => void }) {
  const { grid } = actions;
  return (
    <>
      <DropdownMenuItem
        glyph={ICONS.arrowLeftCentered}
        disabled={!canStep(grid, id, -1)}
        onSelect={act(close, () => actions.arrange(stepItem(grid, id, -1)))}
      >
        {S.appCenter.menu.moveForward}
      </DropdownMenuItem>
      <DropdownMenuItem
        glyph={ICONS.arrowRightCentered}
        disabled={!canStep(grid, id, 1)}
        onSelect={act(close, () => actions.arrange(stepItem(grid, id, 1)))}
      >
        {S.appCenter.menu.moveBackward}
      </DropdownMenuItem>
    </>
  );
}

function RestoreRow({ actions, close }: { actions: GridActions; close: () => void }) {
  return (
    <DropdownMenuItem
      glyph={ICONS.rotateCcw}
      disabled={!actions.customized}
      onSelect={act(close, actions.restoreDefault)}
    >
      {S.appCenter.menu.restoreDefault}
    </DropdownMenuItem>
  );
}

/** Moves focus to the first row of the page just shown (the row that switched it is gone). */
function useFocusFirstRow(page: string) {
  const box = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    box.current?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)?.focus();
  }, [page]);
  return box;
}

export function AppMenu({
  app,
  actions,
  close,
}: {
  app: GridApp;
  actions: GridActions;
  close: () => void;
}) {
  const [page, setPage] = useState<"main" | "move">("main");
  const box = useFocusFirstRow(page);
  const { grid } = actions;
  const building = app.shortcut.build === "building";
  const holder = folderOf(grid, app.id);
  /** A system app is never removed and has no Agent: its menu only opens and arranges it. */
  const system = app.shortcut.system !== undefined;

  if (page === "move") {
    const folders = grid.filter(
      (item): item is GridFolder => item.type === "folder" && item.id !== holder?.id,
    );
    return (
      <div ref={box} className="contents">
        <DropdownMenuItem glyph={ICONS.arrowLeft} onSelect={() => setPage("main")}>
          {S.appCenter.menu.back}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          glyph={ICONS.folderPlus}
          onSelect={act(close, () => actions.newFolder(app))}
        >
          {S.appCenter.menu.newFolder}
        </DropdownMenuItem>
        {folders.length > 0 && <DropdownMenuLabel>{S.appCenter.menu.toFolders}</DropdownMenuLabel>}
        {folders.map((folder) => (
          <DropdownMenuItem
            key={folder.id}
            glyph={ICONS.folder}
            onSelect={act(close, () => actions.arrange(moveIntoFolder(grid, app.id, folder.id)))}
          >
            {folder.name}
          </DropdownMenuItem>
        ))}
      </div>
    );
  }

  return (
    <div ref={box} className="contents">
      <DropdownMenuItem
        glyph={ICONS.appWindow}
        disabled={(building && !actions.isRunning(app)) || app.shortcut.unavailable}
        onSelect={act(close, () => actions.open(app))}
      >
        {S.appCenter.menu.open}
      </DropdownMenuItem>
      {!system && (
        <DropdownMenuItem
          glyph={ICONS.cornersOut}
          disabled={building || app.shortcut.unavailable}
          onSelect={act(close, () => actions.openFullScreen(app))}
        >
          {S.appCenter.menu.openFullScreen}
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem
        glyph={ICONS.folder}
        trailing={<ChevronRightIcon size={ICON_SIZE.chevronDense} />}
        onSelect={() => setPage("move")}
      >
        {S.appCenter.menu.moveTo}
      </DropdownMenuItem>
      <StepRows id={app.id} actions={actions} close={close} />
      {holder !== null && (
        <DropdownMenuItem
          glyph={ICONS.boxArrowOut}
          onSelect={act(close, () => actions.arrange(takeOutOfFolder(grid, app.id)))}
        >
          {S.appCenter.menu.removeFromFolder}
        </DropdownMenuItem>
      )}
      {!system && (
        <>
          <DropdownMenuSeparator />
          {app.shortcut.build === "failed" && (
            <DropdownMenuItem
              glyph={ICONS.alertCircle}
              onSelect={act(close, () => actions.showError(app))}
            >
              {S.appCenter.menu.showError}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            glyph={ICONS.gear}
            disabled={app.shortcut.unavailable}
            onSelect={act(close, () => actions.viewInSettings(app))}
          >
            {S.appCenter.menu.viewInSettings}
          </DropdownMenuItem>
          <DropdownMenuItem
            glyph={ICONS.eyeOff}
            disabled={app.shortcut.unavailable}
            onSelect={act(close, () => actions.removeFromAppCenter(app))}
          >
            {S.appCenter.menu.removeFromAppCenter}
          </DropdownMenuItem>
        </>
      )}
      {actions.customized && (
        <>
          <DropdownMenuSeparator />
          <RestoreRow actions={actions} close={close} />
        </>
      )}
    </div>
  );
}

export function FolderMenu({
  folder,
  actions,
  close,
}: {
  folder: GridFolder;
  actions: GridActions;
  close: () => void;
}) {
  return (
    <>
      <DropdownMenuItem
        glyph={ICONS.folderOpen}
        onSelect={act(close, () => actions.openFolder(folder))}
      >
        {S.appCenter.menu.open}
      </DropdownMenuItem>
      <DropdownMenuItem
        glyph={ICONS.pencil}
        onSelect={act(close, () => actions.renameFolder(folder))}
      >
        {S.appCenter.menu.rename}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <StepRows id={folder.id} actions={actions} close={close} />
      <DropdownMenuItem
        glyph={ICONS.tiles}
        onSelect={act(close, () => actions.dissolveFolder(folder))}
      >
        {S.appCenter.menu.dissolve}
      </DropdownMenuItem>
      {actions.customized && (
        <>
          <DropdownMenuSeparator />
          <RestoreRow actions={actions} close={close} />
        </>
      )}
    </>
  );
}

/** The grid's empty space: a new folder, and restoring the default order. */
export function GridMenu({ actions, close }: { actions: GridActions; close: () => void }) {
  return (
    <>
      <DropdownMenuItem
        glyph={ICONS.folderPlus}
        onSelect={act(close, () => actions.newFolder(null))}
      >
        {S.appCenter.menu.newFolder}
      </DropdownMenuItem>
      <RestoreRow actions={actions} close={close} />
    </>
  );
}
