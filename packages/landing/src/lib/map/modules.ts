/**
 * How a module plugs in: a few telling plugins, the slots of the product by where a person meets
 * them, and what lights up with what. Who fills which slot is read from the code (`SlotUse`); here
 * a slot's code name gets its plain one. A slot without one is not drawn.
 */
import type { SlotUse, Text } from "../../../../docs/map/src/types";

const t = (zh: string, en: string): Text => ({ zh, en });

/** The plugins that are drawn, by folder; the first is chosen at first. */
export const PLUGINS: readonly { id: string; name: Text }[] = [
  { id: "multimodal-tools", name: t("多模态工具", "Multimodal tools") },
  { id: "browser-automation", name: t("浏览器操作", "Browser Automation") },
  { id: "computer-use", name: t("电脑操作", "Computer Use") },
  { id: "task-manager", name: t("任务管理器", "Task Manager") },
  { id: "storage", name: t("存储", "Storage") },
  { id: "use-bento-slides", name: t("Bento 幻灯片", "Bento Slides") },
  { id: "goal", name: t("目标模式", "Goal mode") },
  { id: "sandbox-bwrap", name: t("Linux 沙箱", "Linux sandbox") },
];
/** The product's own modules, which use the same slots. */
export const OWN = "own";

export interface Slot {
  /** Its names in the code, `<Module>.<slot>`; the first is its id. */
  codes: readonly [string, ...string[]];
  name: Text;
}
export interface SlotGroup {
  id: string;
  name: Text;
  slots: readonly Slot[];
}

const slot = (zh: string, en: string, ...codes: [string, ...string[]]): Slot => ({
  codes,
  name: t(zh, en),
});

export const SLOT_GROUPS: readonly SlotGroup[] = [
  {
    id: "server",
    name: t("服务端", "Server"),
    slots: [
      slot("HTTP 接口", "HTTP routes", "HttpModule.routes"),
      slot("WebSocket", "WebSocket", "HttpModule.upgrades"),
      slot("沙箱后端", "Sandbox", "SandboxModule.providers"),
      slot("聊天渠道", "Chat channels", "MessagingModule.connectors"),
      slot("工具的模型", "Tool models", "ToolModelBindingsProvider.bindings"),
      slot("设置项", "Options", "PluginConfigProvider.groups"),
    ],
  },
  {
    id: "cli",
    name: t("CLI", "CLI"),
    slots: [
      slot("在服务端运行", "Run on the server", "PluginCliCommandsProvider.commands"),
      slot(
        "在本机运行",
        "Run where you type",
        "ShippedCommandsModule.commands",
        "CliCommandsModule.commands",
        "CompanyCommandsModule.commands",
      ),
    ],
  },
  {
    id: "interface",
    name: t("界面", "Interface"),
    slots: [
      slot("页面", "Pages", "WebAppModule.pages"),
      slot("侧边栏", "Sidebar", "SidebarModule.sections"),
      slot("右侧栏", "Side panel", "DockModule.panels"),
      slot("设置页", "Settings", "SettingsModule.sections"),
    ],
  },
  {
    id: "agent",
    name: t("Agent", "Agent"),
    slots: [
      slot("Skill", "Skills", "PluginLibraryModule.skills"),
      slot("钩子", "Hooks", "PluginLibraryModule.hooks"),
      slot("MCP 服务", "MCP servers", "PluginLibraryModule.mcpServers"),
      slot("工作台", "Workbenches", "PluginLibraryModule.workbenches"),
    ],
  },
];
const SLOTS = SLOT_GROUPS.flatMap((group) => group.slots);

/** What an address may name: a plugin's folder, `own`, or a slot by any of its code names. */
export type Choice = { from: string; slot?: undefined } | { slot: Slot; from?: undefined };

/** The choice a mark stands for; the first plugin when it names nothing that is drawn. */
export function choiceOf(mark: string | null): Choice {
  const slot = SLOTS.find(({ codes }) => mark !== null && codes.includes(mark));
  if (slot) return { slot };
  const known = mark === OWN || PLUGINS.some(({ id }) => id === mark);
  return { from: known ? mark! : PLUGINS[0]!.id };
}
export const markOf = (choice: Choice): string => choice.from ?? choice.slot.codes[0];

/** How often `from` (a plugin's folder, or `own`) contributes to a slot. */
export function countOf(uses: readonly SlotUse[], from: string, { codes }: Slot): number {
  return uses
    .filter(({ slot }) => codes.includes(slot))
    .reduce((sum, use) => sum + (from === OWN ? use.own : (use.plugins[from] ?? 0)), 0);
}

/**
 * What lights up with a choice, and how many contributions stand behind it: for a plugin the slots
 * by id, for a slot the drawn plugins and `own`. A plugin or slot that is not in it stays dim.
 */
export function litBy(uses: readonly SlotUse[], choice: Choice): ReadonlyMap<string, number> {
  const pairs = choice.slot
    ? [...PLUGINS.map(({ id }) => id), OWN].map(
        (from) => [from, countOf(uses, from, choice.slot)] as const,
      )
    : SLOTS.map((slot) => [slot.codes[0], countOf(uses, choice.from, slot)] as const);
  return new Map(pairs.filter(([, count]) => count > 0));
}

/** All who fill a slot: the product's own contributions, and those of every plugin, drawn or not. */
export function filledBy(uses: readonly SlotUse[], slot: Slot): { own: number; plugins: number } {
  const plugins = new Set(
    uses.filter((use) => slot.codes.includes(use.slot)).flatMap((use) => Object.keys(use.plugins)),
  );
  return { own: countOf(uses, OWN, slot), plugins: plugins.size };
}
