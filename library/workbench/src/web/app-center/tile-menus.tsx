/**
 * What the App Center's context menus hold: an app tile's, a folder tile's, and the grid's own
 * for its empty space, in kit ContextMenu rows. Every arrangement the pointer makes by dragging is
 * here too, so the keyboard (Shift+F10, the ContextMenu key) and touch (press and hold) reach all of
 * it: "Move to" is a submenu with "New folder…" (the new-folder dialog with the app picked) and the
 * existing folders, and forward / backward step an item through the grid or its folder. The empty
 * space's menu opens the new-folder dialog too. A workbench's menu also carries the App Center
 * visibility action. System tiles can be opened and arranged. A row runs its action and the menu
 * closes, handing focus back to the tile.
 */
import {
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from "@prismshadow/penguin-kit";
import {
  AppWindowIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  CircleAlertIcon,
  EyeOffIcon,
  FolderIcon,
  FolderInputIcon,
  FolderOpenIcon,
  FolderOutputIcon,
  FolderPlusIcon,
  LayoutGridIcon,
  Maximize2Icon,
  PencilIcon,
  RotateCcwIcon,
  SettingsIcon,
} from "lucide-react";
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

function StepRows({ id, actions }: { id: string; actions: GridActions }) {
  const { grid } = actions;
  return (
    <>
      <ContextMenuItem
        disabled={!canStep(grid, id, -1)}
        onClick={() => actions.arrange(stepItem(grid, id, -1))}
      >
        <ArrowLeftIcon className="rtl:rotate-180" />
        {S.appCenter.menu.moveForward}
      </ContextMenuItem>
      <ContextMenuItem
        disabled={!canStep(grid, id, 1)}
        onClick={() => actions.arrange(stepItem(grid, id, 1))}
      >
        <ArrowRightIcon className="rtl:rotate-180" />
        {S.appCenter.menu.moveBackward}
      </ContextMenuItem>
    </>
  );
}

function RestoreRow({ actions }: { actions: GridActions }) {
  return (
    <ContextMenuItem disabled={!actions.customized} onClick={actions.restoreDefault}>
      <RotateCcwIcon />
      {S.appCenter.menu.restoreDefault}
    </ContextMenuItem>
  );
}

export function AppMenu({
  app,
  actions,
  arrangeable = true,
}: {
  app: GridApp;
  actions: GridActions;
  /**
   * False for a tile outside the arrangement — a machine's app in the "Remote machine apps" folder, a
   * search result, the recently used row: only its open and app rows, no moves.
   */
  arrangeable?: boolean;
}) {
  const { grid } = actions;
  const building = app.shortcut.build === "building";
  const holder = folderOf(grid, app.id);
  /** A system app is never removed and has no Agent: its menu only opens and arranges it. */
  const system = app.shortcut.system !== undefined;
  const folders = grid.filter(
    (item): item is GridFolder => item.type === "folder" && item.id !== holder?.id,
  );
  return (
    <>
      <ContextMenuGroup>
        <ContextMenuItem
          disabled={(building && !actions.isRunning(app)) || app.shortcut.unavailable}
          onClick={() => actions.open(app)}
        >
          <AppWindowIcon />
          {S.appCenter.menu.open}
        </ContextMenuItem>
        {!system && (
          <ContextMenuItem
            disabled={building || app.shortcut.unavailable}
            onClick={() => actions.openFullScreen(app)}
          >
            <Maximize2Icon />
            {S.appCenter.menu.openFullScreen}
          </ContextMenuItem>
        )}
      </ContextMenuGroup>
      {arrangeable && (
        <>
          <ContextMenuSeparator />
          <ContextMenuGroup>
            <ContextMenuSub>
              <ContextMenuSubTrigger>
                <FolderInputIcon />
                {S.appCenter.menu.moveTo}
              </ContextMenuSubTrigger>
              <ContextMenuSubContent className="w-56">
                <ContextMenuItem onClick={() => actions.newFolder(app)}>
                  <FolderPlusIcon />
                  {S.appCenter.menu.newFolder}
                </ContextMenuItem>
                {folders.length > 0 && (
                  <ContextMenuGroup>
                    <ContextMenuLabel>{S.appCenter.menu.toFolders}</ContextMenuLabel>
                    {folders.map((folder) => (
                      <ContextMenuItem
                        key={folder.id}
                        onClick={() => actions.arrange(moveIntoFolder(grid, app.id, folder.id))}
                      >
                        <FolderIcon />
                        <span className="min-w-0 break-words">{folder.name}</span>
                      </ContextMenuItem>
                    ))}
                  </ContextMenuGroup>
                )}
              </ContextMenuSubContent>
            </ContextMenuSub>
            <StepRows id={app.id} actions={actions} />
            {holder !== null && (
              <ContextMenuItem onClick={() => actions.arrange(takeOutOfFolder(grid, app.id))}>
                <FolderOutputIcon />
                {S.appCenter.menu.removeFromFolder}
              </ContextMenuItem>
            )}
          </ContextMenuGroup>
        </>
      )}
      {!system && (
        <>
          <ContextMenuSeparator />
          <ContextMenuGroup>
            {app.shortcut.build === "failed" && (
              <ContextMenuItem onClick={() => actions.showError(app)}>
                <CircleAlertIcon />
                {S.appCenter.menu.showError}
              </ContextMenuItem>
            )}
            <ContextMenuItem
              disabled={app.shortcut.unavailable}
              onClick={() => actions.viewInSettings(app)}
            >
              <SettingsIcon />
              {S.appCenter.menu.viewInSettings}
            </ContextMenuItem>
            <ContextMenuItem
              disabled={app.shortcut.unavailable}
              onClick={() => actions.removeFromAppCenter(app)}
            >
              <EyeOffIcon />
              {S.appCenter.menu.removeFromAppCenter}
            </ContextMenuItem>
          </ContextMenuGroup>
        </>
      )}
      {arrangeable && actions.customized && (
        <>
          <ContextMenuSeparator />
          <RestoreRow actions={actions} />
        </>
      )}
    </>
  );
}

export function FolderMenu({ folder, actions }: { folder: GridFolder; actions: GridActions }) {
  return (
    <>
      <ContextMenuGroup>
        <ContextMenuItem onClick={() => actions.openFolder(folder)}>
          <FolderOpenIcon />
          {S.appCenter.menu.open}
        </ContextMenuItem>
        <ContextMenuItem onClick={() => actions.renameFolder(folder)}>
          <PencilIcon />
          {S.appCenter.menu.rename}
        </ContextMenuItem>
      </ContextMenuGroup>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        <StepRows id={folder.id} actions={actions} />
        <ContextMenuItem onClick={() => actions.dissolveFolder(folder)}>
          <LayoutGridIcon />
          {S.appCenter.menu.dissolve}
        </ContextMenuItem>
      </ContextMenuGroup>
      {actions.customized && (
        <>
          <ContextMenuSeparator />
          <RestoreRow actions={actions} />
        </>
      )}
    </>
  );
}

/** The grid's empty space: a new folder, and restoring the default order. */
export function GridMenu({ actions }: { actions: GridActions }) {
  return (
    <>
      <ContextMenuItem onClick={() => actions.newFolder(null)}>
        <FolderPlusIcon />
        {S.appCenter.menu.newFolder}
      </ContextMenuItem>
      <RestoreRow actions={actions} />
    </>
  );
}
