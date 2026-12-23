/**
 * What the App Center's context menus hold: an app tile's, a folder tile's, and the grid's own
 * for its empty space. Every entry is words with a key at its end that runs it while the menu is
 * open, in the menus' one order (lib/menu-keys.ts). Every arrangement the pointer makes by dragging
 * is here too, so the keyboard (Shift+F10, the ContextMenu key) and touch (press and hold) reach
 * all of it: "Move to" is a submenu with "New folder…" (the new-folder dialog with the app picked)
 * and the existing folders, and forward / backward step an item through the grid or its folder. The
 * empty space's menu opens the new-folder dialog too, and restores the default order. A workbench's
 * menu also hides it, as Delete does on its card. System tiles can be opened and arranged. An entry
 * runs its action and the menu closes, handing focus back to the tile.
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
import { MENU_KEY, RowMenuItems, S, type RowActionItem } from "@prismshadow/penguin-web/internal";
import { canStep, folderOf, type GridApp, type GridFolder, type GridItem } from "./arrangement";

/** What the menus act through: the grid as shown, and the page's own actions. */
export interface GridActions {
  grid: readonly GridItem[];
  /** The viewer has an arrangement of their own, so restoring the default does something. */
  customized: boolean;
  /** Moves an item one place through the grid or its folder. */
  step: (item: GridItem, delta: -1 | 1) => void;
  moveInto: (app: GridApp, folder: GridFolder) => void;
  takeOut: (app: GridApp) => void;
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

/** An entry as the shared menus take it; `disabled` says why it can't be used now. */
const entry = (
  id: string,
  label: string,
  group: RowActionItem["group"],
  hotkey: string,
  onSelect: () => void,
  disabled: string | false = false,
): RowActionItem => ({
  id,
  label,
  // The menus draw words alone.
  icon: null,
  ...(group !== undefined ? { group } : {}),
  hotkey,
  ...(disabled !== false ? { disabled } : {}),
  onSelect,
});

const stepEntries = (item: GridItem, { grid, step }: GridActions): RowActionItem[] => [
  entry(
    "forward",
    S.appCenter.menu.moveForward,
    "move",
    MENU_KEY.before,
    () => step(item, -1),
    !canStep(grid, item.id, -1) && S.appCenter.menu.isFirst,
  ),
  entry(
    "backward",
    S.appCenter.menu.moveBackward,
    "move",
    MENU_KEY.after,
    () => step(item, 1),
    !canStep(grid, item.id, 1) && S.appCenter.menu.isLast,
  ),
];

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
  const building = app.shortcut.build === "building" && S.appCenter.building;
  const offline = app.shortcut.unavailable === true && S.appCenter.remoteOffline;
  const holder = folderOf(grid, app.id);
  /** A system app is never removed and has no Agent: its menu only opens and arranges it. */
  const system = app.shortcut.system !== undefined;
  const folders = grid.filter(
    (item): item is GridFolder => item.type === "folder" && item.id !== holder?.id,
  );
  const { menu } = S.appCenter;
  const entries = [
    entry(
      "open",
      menu.open,
      "open",
      MENU_KEY.open,
      () => actions.open(app),
      offline || (!actions.isRunning(app) && building),
    ),
  ];
  if (!system)
    entries.push(
      entry(
        "full-screen",
        menu.openFullScreen,
        "open",
        MENU_KEY.fullScreen,
        () => actions.openFullScreen(app),
        offline || building,
      ),
    );
  if (!system && app.shortcut.build === "failed")
    entries.push(
      entry("error", menu.showError, "change", MENU_KEY.error, () => actions.showError(app)),
    );
  if (!system)
    entries.push(
      entry(
        "settings",
        menu.viewInSettings,
        "change",
        MENU_KEY.settings,
        () => actions.viewInSettings(app),
        offline,
      ),
    );
  const moves = stepEntries(app, actions);
  if (holder !== null)
    moves.push(
      entry("take-out", menu.removeFromFolder, "move", MENU_KEY.takeOut, () =>
        actions.takeOut(app),
      ),
    );
  return (
    <>
      <RowMenuItems items={entries} kind="context" />
      {arrangeable && (
        <>
          <ContextMenuSeparator />
          <ContextMenuSub>
            <ContextMenuSubTrigger>{menu.moveTo}</ContextMenuSubTrigger>
            <ContextMenuSubContent className="w-56">
              <RowMenuItems
                items={[
                  entry("new-folder", menu.newFolder, "open", MENU_KEY.new, () =>
                    actions.newFolder(app),
                  ),
                ]}
                kind="context"
              />
              {folders.length > 0 && (
                <ContextMenuGroup>
                  <ContextMenuLabel>{menu.toFolders}</ContextMenuLabel>
                  {folders.map((folder) => (
                    <ContextMenuItem key={folder.id} onClick={() => actions.moveInto(app, folder)}>
                      <span className="min-w-0 break-words">{folder.name}</span>
                    </ContextMenuItem>
                  ))}
                </ContextMenuGroup>
              )}
            </ContextMenuSubContent>
          </ContextMenuSub>
          <RowMenuItems items={moves} kind="context" />
        </>
      )}
      {!system && (
        <>
          <ContextMenuSeparator />
          <RowMenuItems
            items={[
              entry(
                "hide",
                menu.removeFromAppCenter,
                "remove",
                MENU_KEY.remove,
                () => actions.removeFromAppCenter(app),
                offline,
              ),
            ]}
            kind="context"
          />
        </>
      )}
    </>
  );
}

export function FolderMenu({ folder, actions }: { folder: GridFolder; actions: GridActions }) {
  const { menu } = S.appCenter;
  return (
    <RowMenuItems
      items={[
        entry("open", menu.open, "open", MENU_KEY.open, () => actions.openFolder(folder)),
        entry("rename", menu.rename, "change", MENU_KEY.rename, () => actions.renameFolder(folder)),
        ...stepEntries(folder, actions),
        entry("ungroup", menu.dissolve, "remove", MENU_KEY.remove, () =>
          actions.dissolveFolder(folder),
        ),
      ]}
      kind="context"
    />
  );
}

/** What the page itself can do: a new folder, its hidden apps, and restoring the default order. */
export const pageEntries = {
  newFolder: (run: () => void) =>
    entry("new-folder", S.appCenter.menu.newFolder, "open", MENU_KEY.new, run),
  hidden: (run: () => void) =>
    entry("hidden", S.appCenter.hiddenWorkbenches, "open", MENU_KEY.hidden, run),
  restore: (customized: boolean, run: () => void) =>
    entry(
      "restore",
      S.appCenter.menu.restoreDefault,
      "change",
      MENU_KEY.defaults,
      run,
      !customized && S.appCenter.menu.isDefault,
    ),
};

/** The grid's empty space. */
export function GridMenu({ actions }: { actions: GridActions }) {
  return (
    <RowMenuItems
      items={[
        pageEntries.newFolder(() => actions.newFolder(null)),
        pageEntries.restore(actions.customized, actions.restoreDefault),
      ]}
      kind="context"
    />
  );
}
