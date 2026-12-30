/**
 * The macOS menu bar as data — pure, no Electron imports (unit-tested). menu.ts turns it into the
 * native menu and binds it. Windows and Linux keep their hidden bar, which menu.ts builds itself.
 *
 * Three kinds of entry:
 *
 * - `command`: something the page does, by the page's own name for it. Its key is the one the page
 *   reports (menu-commands.ts), so a key changed in Settings › Keyboard changes here too, and there
 *   is no second definition of it.
 * - `role`: something Electron and macOS do, with their own key. They are listed in the page's
 *   table of the keys this menu takes (packages/web/src/lib/shortcuts/reserved.ts).
 * - `action`: something of the shell's own.
 *
 * Reload and the developer tools are in a submenu of their own at the end of View: they are for
 * people who look for them, and a reload chosen by mistake costs the page its state.
 *
 * The words are written here for the tray's reason (tray-menu.ts): the bar is drawn before any page
 * has loaded, and the shell cannot import from packages/web. A command is called what Settings ›
 * Keyboard calls it, and the edit entries what the right-click menu does (edit-menu.ts); the rest
 * are macOS's own words in each language.
 */
import type { MenuCommand } from "./menu-channel.js";
import type { MenuKeys } from "./menu-commands.js";
import type { TrayLocale } from "./tray-menu.js";

export type AppMenuAction = "check-updates" | "install-cli" | "new-window" | "docs" | "github";

/** The Electron menu roles the bar uses. */
export type AppMenuRole =
  | "about"
  | "services"
  | "hide"
  | "hideOthers"
  | "unhide"
  | "quit"
  | "close"
  | "undo"
  | "redo"
  | "cut"
  | "copy"
  | "paste"
  | "pasteAndMatchStyle"
  | "delete"
  | "selectAll"
  | "startSpeaking"
  | "stopSpeaking"
  | "resetZoom"
  | "zoomIn"
  | "zoomOut"
  | "togglefullscreen"
  | "reload"
  | "forceReload"
  | "toggleDevTools"
  | "minimize"
  | "zoom"
  | "front";

export type AppMenuEntry =
  | { type: "separator" }
  | { command: MenuCommand; label: string; accelerator: string | null }
  | { action: AppMenuAction; label: string; accelerator?: string; enabled?: boolean }
  /** `hidden`: only the key works, for a second key to an entry that is listed already. */
  | { role: AppMenuRole; label: string; accelerator?: string; hidden?: true }
  | { label: string; submenu: AppMenuEntry[] };

export interface AppMenu {
  label: string;
  /** Tells macOS which menu this is: it adds the open windows, or the search field, itself. */
  role?: "window" | "help";
  submenu: AppMenuEntry[];
}

export interface AppMenuInput {
  appName: string;
  locale: TrayLocale;
  keys: MenuKeys;
  /** Whether the keyboard is in a panel of the window in front, with a tab to close. */
  closesTab: boolean;
  /** Whether this install can put the `penguin` command on the PATH (cli-install.ts). */
  installsCli: boolean;
  updates: boolean;
}

/** New Window is the shell's own, so its key is as well: macOS's usual one beside a ⌘N that is taken. */
export const NEW_WINDOW_ACCELERATOR = "Shift+Command+N";

const CLOSE_WINDOW_ALWAYS = "Shift+Command+W";

interface AppMenuLabels {
  about: (app: string) => string;
  settings: string;
  checkForUpdates: string;
  installCli: string;
  services: string;
  hide: (app: string) => string;
  hideOthers: string;
  showAll: string;
  quit: (app: string) => string;
  file: string;
  newChat: string;
  newWindow: string;
  closeTab: string;
  closeWindow: string;
  edit: string;
  undo: string;
  redo: string;
  cut: string;
  copy: string;
  paste: string;
  pasteAndMatchStyle: string;
  delete: string;
  selectAll: string;
  find: string;
  findAll: string;
  search: string;
  speech: string;
  startSpeaking: string;
  stopSpeaking: string;
  view: string;
  sidebar: string;
  rightSidebar: string;
  bottomPanel: string;
  terminal: string;
  commandPalette: string;
  defaultLook: string;
  actualSize: string;
  zoomIn: string;
  zoomOut: string;
  fullScreen: string;
  developer: string;
  reload: string;
  forceReload: string;
  devTools: string;
  window: string;
  minimize: string;
  zoom: string;
  bringAllToFront: string;
  help: string;
  docs: (app: string) => string;
  github: string;
}

const APP_MENU_LABELS: Record<TrayLocale, AppMenuLabels> = {
  en: {
    about: (app) => `About ${app}`,
    settings: "Settings…",
    checkForUpdates: "Check for Updates…",
    installCli: "Install 'penguin' Command…",
    services: "Services",
    hide: (app) => `Hide ${app}`,
    hideOthers: "Hide Others",
    showAll: "Show All",
    quit: (app) => `Quit ${app}`,
    file: "File",
    newChat: "New Chat",
    newWindow: "New Window",
    closeTab: "Close Tab",
    closeWindow: "Close Window",
    edit: "Edit",
    undo: "Undo",
    redo: "Redo",
    cut: "Cut",
    copy: "Copy",
    paste: "Paste",
    pasteAndMatchStyle: "Paste and Match Style",
    delete: "Delete",
    selectAll: "Select All",
    find: "Find in Page…",
    findAll: "Find in All Areas…",
    search: "Search…",
    speech: "Speech",
    startSpeaking: "Start Speaking",
    stopSpeaking: "Stop Speaking",
    view: "View",
    sidebar: "Show or Hide Sidebar",
    rightSidebar: "Show or Hide Right Sidebar",
    bottomPanel: "Show or Hide Bottom Panel",
    terminal: "Show or Hide Terminal",
    commandPalette: "Command Palette…",
    defaultLook: "Restore Default Look",
    actualSize: "Actual Size",
    zoomIn: "Zoom In",
    zoomOut: "Zoom Out",
    fullScreen: "Enter or Exit Full Screen",
    developer: "Developer",
    reload: "Reload",
    forceReload: "Force Reload",
    devTools: "Developer Tools",
    window: "Window",
    minimize: "Minimize",
    zoom: "Zoom",
    bringAllToFront: "Bring All to Front",
    help: "Help",
    docs: (app) => `${app} Help`,
    github: "Project on GitHub",
  },
  zh: {
    about: (app) => `关于 ${app}`,
    settings: "设置…",
    checkForUpdates: "检查更新…",
    installCli: "安装 penguin 命令…",
    services: "服务",
    hide: (app) => `隐藏 ${app}`,
    hideOthers: "隐藏其他",
    showAll: "全部显示",
    quit: (app) => `退出 ${app}`,
    file: "文件",
    newChat: "新建对话",
    newWindow: "新建窗口",
    closeTab: "关闭标签页",
    closeWindow: "关闭窗口",
    edit: "编辑",
    undo: "撤销",
    redo: "重做",
    cut: "剪切",
    copy: "复制",
    paste: "粘贴",
    pasteAndMatchStyle: "粘贴并匹配样式",
    delete: "删除",
    selectAll: "全选",
    find: "页内查找…",
    findAll: "在所有区域查找…",
    search: "搜索…",
    speech: "语音",
    startSpeaking: "开始朗读",
    stopSpeaking: "停止朗读",
    view: "显示",
    sidebar: "显示或隐藏侧栏",
    rightSidebar: "显示或隐藏右侧栏",
    bottomPanel: "显示或隐藏下侧栏",
    terminal: "显示或隐藏终端",
    commandPalette: "命令面板…",
    defaultLook: "恢复默认外观",
    actualSize: "实际大小",
    zoomIn: "放大",
    zoomOut: "缩小",
    fullScreen: "进入或退出全屏幕",
    developer: "开发者",
    reload: "重新加载",
    forceReload: "强制重新加载",
    devTools: "开发者工具",
    window: "窗口",
    minimize: "最小化",
    zoom: "缩放",
    bringAllToFront: "前置全部窗口",
    help: "帮助",
    docs: (app) => `${app} 帮助`,
    github: "GitHub 上的项目",
  },
};

const SEPARATOR: AppMenuEntry = { type: "separator" };

/**
 * Close, as an app with tabs has it: ⌘W is the tab's while there is one to close and the window's
 * otherwise, and ⇧⌘W is always the window's.
 */
function closeEntries(input: AppMenuInput, tab: AppMenuEntry, window: string): AppMenuEntry[] {
  const always = { role: "close", label: window, accelerator: CLOSE_WINDOW_ALWAYS } as const;
  if (!input.closesTab)
    return [
      { role: "close", label: window },
      { ...always, hidden: true },
    ];
  // A tab given another key leaves ⌘W to the window.
  return input.keys.get("dock.closeTab") === "Command+W"
    ? [tab, always]
    : [tab, { role: "close", label: window }, { ...always, hidden: true }];
}

/** The bar, menu by menu, in the given language. */
export function appMenu(input: AppMenuInput): AppMenu[] {
  const t = APP_MENU_LABELS[input.locale];
  const command = (id: MenuCommand, label: string): AppMenuEntry => ({
    command: id,
    label,
    accelerator: input.keys.get(id) ?? null,
  });
  return [
    {
      label: input.appName,
      submenu: [
        { role: "about", label: t.about(input.appName) },
        { action: "check-updates", label: t.checkForUpdates, enabled: input.updates },
        SEPARATOR,
        command("settings.open", t.settings),
        ...(input.installsCli
          ? [{ action: "install-cli", label: t.installCli } satisfies AppMenuEntry]
          : []),
        SEPARATOR,
        { role: "services", label: t.services },
        SEPARATOR,
        { role: "hide", label: t.hide(input.appName) },
        { role: "hideOthers", label: t.hideOthers },
        { role: "unhide", label: t.showAll },
        SEPARATOR,
        { role: "quit", label: t.quit(input.appName) },
      ],
    },
    {
      label: t.file,
      submenu: [
        command("chat.new", t.newChat),
        { action: "new-window", label: t.newWindow, accelerator: NEW_WINDOW_ACCELERATOR },
        SEPARATOR,
        ...closeEntries(input, command("dock.closeTab", t.closeTab), t.closeWindow),
      ],
    },
    {
      label: t.edit,
      submenu: [
        { role: "undo", label: t.undo },
        { role: "redo", label: t.redo },
        SEPARATOR,
        { role: "cut", label: t.cut },
        { role: "copy", label: t.copy },
        { role: "paste", label: t.paste },
        { role: "pasteAndMatchStyle", label: t.pasteAndMatchStyle },
        { role: "delete", label: t.delete },
        { role: "selectAll", label: t.selectAll },
        SEPARATOR,
        command("find.open", t.find),
        command("find.all", t.findAll),
        command("search.open", t.search),
        SEPARATOR,
        {
          label: t.speech,
          submenu: [
            { role: "startSpeaking", label: t.startSpeaking },
            { role: "stopSpeaking", label: t.stopSpeaking },
          ],
        },
      ],
    },
    {
      label: t.view,
      submenu: [
        command("sidebar.toggle", t.sidebar),
        command("dock.toggleRight", t.rightSidebar),
        command("dock.toggleBottom", t.bottomPanel),
        command("terminal.toggle", t.terminal),
        SEPARATOR,
        command("palette.toggle", t.commandPalette),
        command("appearance.reset", t.defaultLook),
        SEPARATOR,
        { role: "resetZoom", label: t.actualSize },
        { role: "zoomIn", label: t.zoomIn },
        // Electron's key for it is ⌘+, which takes Shift on most keyboards; every Mac app also
        // answers the same key without it.
        { role: "zoomIn", label: t.zoomIn, accelerator: "Command+=", hidden: true },
        { role: "zoomOut", label: t.zoomOut },
        SEPARATOR,
        { role: "togglefullscreen", label: t.fullScreen },
        SEPARATOR,
        {
          label: t.developer,
          submenu: [
            { role: "reload", label: t.reload },
            { role: "forceReload", label: t.forceReload },
            { role: "toggleDevTools", label: t.devTools },
          ],
        },
      ],
    },
    {
      label: t.window,
      role: "window",
      submenu: [
        { role: "minimize", label: t.minimize },
        { role: "zoom", label: t.zoom },
        SEPARATOR,
        { role: "front", label: t.bringAllToFront },
      ],
    },
    {
      label: t.help,
      role: "help",
      submenu: [
        { action: "docs", label: t.docs(input.appName) },
        { action: "github", label: t.github },
      ],
    },
  ];
}

/**
 * The Dock icon's own entries, above the open windows and the ones macOS adds itself. No keys: the
 * Dock shows none.
 */
export function dockMenu(locale: TrayLocale): AppMenuEntry[] {
  const t = APP_MENU_LABELS[locale];
  return [
    { command: "chat.new", label: t.newChat, accelerator: null },
    { action: "new-window", label: t.newWindow },
  ];
}
