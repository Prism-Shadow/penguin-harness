/**
 * Application menu. Electron's default menu cannot be extended, only replaced, so the
 * standard structure is rebuilt here.
 *
 * macOS shows it at the top of the screen, and there it is a full menu bar: what is in it is data
 * (app-menu.ts), in the app's language and with the page's own keys, and it is drawn again when
 * either changes. The Dock icon's menu, drawn with it, has the two entries that start something.
 *
 * On Windows and Linux the menu bar itself stays hidden (main.ts) — F10 brings it up — and it holds
 * the standard roles and the native-only shell actions: installing the bundled `penguin` command,
 * and checking for desktop updates. The same actions are offered from the page's command palette,
 * over the server's /api/command relay.
 *
 * A key the shell means to guarantee is not left to a menu accelerator: the page is offered
 * every key first, so main.ts binds those on `before-input-event` (see shortcuts.ts). The macOS
 * bar's entries for the page's commands count on that order: the page answers its own key itself,
 * and the entry's key acts only where the page never saw it, in a tab of the built-in browser or
 * with no window open.
 *
 * Installing this build's server onto an SSH host used to live here too; it is now the
 * Machines page in the Web App, served by the server itself (packages/server/src/machines)
 * so that it travels by hot push and works in a browser, not just in this shell.
 */
import { app, Menu, shell } from "electron";
import type { MenuItemConstructorOptions } from "electron";
import { appMenu, dockMenu } from "./app-menu.js";
import type { AppMenuAction, AppMenuEntry } from "./app-menu.js";
import { MENU_COMMANDS } from "./menu-channel.js";
import type { MenuCommand } from "./menu-channel.js";
import type { MenuKeys } from "./menu-commands.js";
import type { TrayLocale } from "./tray-menu.js";
import { checkForUpdatesManually, updatesAvailableInThisForm } from "./updater.js";

const REPO_URL = "https://github.com/Prism-Shadow/penguin-harness";
const DOCS_URL = "https://penguin.ooo/docs";

export interface AppMenuOptions {
  includeCliInstall: boolean;
  onInstallCli: () => void;
  onNewWindow: () => void;
  /** An entry for one of the page's commands was chosen; `byKey`: by its key, not the pointer. */
  onCommand: (id: MenuCommand, byKey: boolean) => void;
  locale: () => TrayLocale;
  /** The page's keys for its commands. */
  keys: () => MenuKeys;
  /** Whether the command would do something now. */
  enabled: (id: MenuCommand) => boolean;
  /** Whether a window can be opened now. */
  canOpenWindow: () => boolean;
}

export interface AppMenuHandle {
  /**
   * The language, the keys, the window in front or what its page answers may have changed: draws the
   * bar again if its text did, and lets the entries go live or grey if not.
   */
  refresh(): void;
}

const NEW_WINDOW_ID = "new-window";

function runAction(action: AppMenuAction, opts: AppMenuOptions): void {
  switch (action) {
    case "check-updates":
      void checkForUpdatesManually();
      return;
    case "install-cli":
      opts.onInstallCli();
      return;
    case "new-window":
      opts.onNewWindow();
      return;
    case "docs":
      void shell.openExternal(DOCS_URL);
      return;
    case "github":
      void shell.openExternal(REPO_URL);
      return;
  }
}

function nativeEntry(entry: AppMenuEntry, opts: AppMenuOptions): MenuItemConstructorOptions {
  if ("submenu" in entry) {
    return { label: entry.label, submenu: entry.submenu.map((inner) => nativeEntry(inner, opts)) };
  }
  if ("type" in entry) return { type: "separator" };
  if ("role" in entry) {
    return {
      role: entry.role,
      label: entry.label,
      ...(entry.accelerator !== undefined ? { accelerator: entry.accelerator } : {}),
      ...(entry.hidden === true ? { visible: false, acceleratorWorksWhenHidden: true } : {}),
    };
  }
  if ("command" in entry) {
    return {
      id: entry.command,
      label: entry.label,
      enabled: opts.enabled(entry.command),
      ...(entry.accelerator !== null ? { accelerator: entry.accelerator } : {}),
      click: (_item, _window, event) =>
        opts.onCommand(entry.command, event.triggeredByAccelerator === true),
    };
  }
  return {
    ...(entry.action === "new-window" ? { id: NEW_WINDOW_ID } : {}),
    label: entry.label,
    enabled: entry.action === "new-window" ? opts.canOpenWindow() : (entry.enabled ?? true),
    ...(entry.accelerator !== undefined ? { accelerator: entry.accelerator } : {}),
    click: () => runAction(entry.action, opts),
  };
}

export function installAppMenu(opts: AppMenuOptions): AppMenuHandle {
  if (process.platform !== "darwin") {
    installHiddenMenu(opts);
    return { refresh: () => undefined };
  }
  let drawn = "";
  let menus: Menu[] = [];
  /** Whether the bar had to be drawn again. */
  const redraw = (): boolean => {
    const bar = appMenu({
      appName: app.name,
      locale: opts.locale(),
      keys: opts.keys(),
      closesTab: opts.enabled("dock.closeTab"),
      installsCli: opts.includeCliInstall,
      updates: updatesAvailableInThisForm(),
    });
    const text = JSON.stringify(bar);
    if (text === drawn) return false;
    drawn = text;
    const menu = Menu.buildFromTemplate(
      bar.map(({ label, role, submenu }) => ({
        label,
        ...(role !== undefined ? { role } : {}),
        submenu: submenu.map((entry) => nativeEntry(entry, opts)),
      })),
    );
    Menu.setApplicationMenu(menu);
    const dock = Menu.buildFromTemplate(
      dockMenu(opts.locale()).map((entry) => nativeEntry(entry, opts)),
    );
    app.dock?.setMenu(dock);
    menus = [menu, dock];
    return true;
  };
  const refresh = (): void => {
    if (redraw()) return;
    for (const menu of menus) {
      for (const id of Object.keys(MENU_COMMANDS) as MenuCommand[]) {
        const item = menu.getMenuItemById(id);
        if (item) item.enabled = opts.enabled(id);
      }
      const newWindow = menu.getMenuItemById(NEW_WINDOW_ID);
      if (newWindow) newWindow.enabled = opts.canOpenWindow();
    }
  };
  refresh();
  return { refresh };
}

/** Windows and Linux: the bar F10 brings up. */
function installHiddenMenu(opts: AppMenuOptions): void {
  const cliItems: MenuItemConstructorOptions[] = opts.includeCliInstall
    ? [{ label: "Install 'penguin' Command…", click: opts.onInstallCli }, { type: "separator" }]
    : [];
  const template: MenuItemConstructorOptions[] = [
    { label: "File", submenu: [...cliItems, { role: "quit" }] },
    { role: "editMenu" },
    { role: "viewMenu" },
    { role: "windowMenu" },
    {
      role: "help",
      submenu: [
        {
          label: "Check for Updates…",
          enabled: updatesAvailableInThisForm(),
          click: () => void checkForUpdatesManually(),
        },
        { type: "separator" },
        { label: "Project on GitHub", click: () => void shell.openExternal(REPO_URL) },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
