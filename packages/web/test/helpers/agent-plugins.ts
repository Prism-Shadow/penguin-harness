/**
 * The Agent the Plugins tab's suites look at (agent-plugins-subpage.test.ts,
 * agent-parts-subpages.test.ts): an Agent carrying all of the Charts plugin — its Skill, its hook
 * package, its MCP server and its Board workbench — beside a Skill and a workbench of the user's
 * own, on a server whose library also has Notes kit, which the Agent carries nothing of. The
 * server is the shared fake (agent-app.ts); this only says what it holds, and how to reach the
 * tab's parts on screen.
 */
import { createElement as h } from "react";
import { beforeEach } from "vitest";
import type { ReactElement } from "react";
import type {
  AgentMcpServerItem,
  HookItem,
  PluginItem,
  SkillMetadataItem,
  WorkbenchInfo,
} from "@prismshadow/penguin-server/api";
import { toastStore } from "@prismshadow/penguin-ui";
import { AgentSettingsPage } from "@prismshadow/penguin-library-agent/web/agents/agent-settings-page";
import { en } from "../../src/lib/strings-en";
import { AGENT_ID, PROJECT_ID, agentServer, mountAgentApp } from "./agent-app";
import { button, field, menuItem, run, type, waitFor } from "./dom";
import { hearToasts } from "./toasts";

export const AGENT_PATH = `/api/projects/${PROJECT_ID}/agents/${AGENT_ID}`;

export const CHART: SkillMetadataItem = {
  name: "chart",
  description: "Draw a chart",
  version: "1",
};
/** The user's own Skill: no library plugin contributes one of its name. */
export const NOTES: SkillMetadataItem = { name: "notes", description: "Keep notes", version: "" };
export const HOOK: HookItem = {
  name: "charts",
  description: "Checks charts",
  version: "1",
  events: ["stop"],
};
export const MCP: AgentMcpServerItem = {
  name: "chart-api",
  transport: "http",
  target: "https://charts.example/mcp",
  plugin: "charts",
  missingKeys: [],
  signIn: false,
};

export const CHARTS = {
  name: "charts",
  title: "Charts",
  description: "Draw charts",
  version: "1.0.0",
  package: "@penguinharness/charts",
  source: "builtin",
  skills: [CHART],
  hooks: ["stop"],
  hookVersion: "1",
  mcpServers: [
    {
      name: "chart-api",
      transport: "http",
      target: MCP.target,
      setup: [],
      oauth: false,
      signIn: false,
    },
  ],
  workbenches: [{ name: "board", version: "1" }],
} as PluginItem;

/** A library plugin of one Skill, which the Agent does not carry. */
export const NOTES_KIT = {
  name: "notes-kit",
  title: "Notes kit",
  description: "Jot things down",
  version: "0.3.0",
  package: "@penguinharness/notes-kit",
  source: "builtin",
  skills: [{ name: "jot", description: "Jot a note", version: "1" }],
  hooks: [],
  mcpServers: [],
  workbenches: [],
} as unknown as PluginItem;

export const workbench = (id: string, name: string, tab?: string): WorkbenchInfo => ({
  id,
  name,
  version: "1",
  revision: "current",
  uiRev: null,
  loadedAt: "2026-11-05T00:00:00Z",
  error: null,
  hints: [],
  tabs:
    tab === undefined
      ? []
      : [{ id: `${id}.main`, key: "main", title: tab, renderer: { iframe: { src: `/${id}` } } }],
});

type Options = NonNullable<Parameters<typeof agentServer>[1]>;

/**
 * The Agent's settings at `at` (its Plugins sub-page by default), once `ready` holds — by default
 * once the Charts plugin is named on screen.
 */
export async function openAgentPlugins({
  at = `/agents/${AGENT_ID}?tab=plugins`,
  hooks = [HOOK],
  ready = () => document.body.textContent?.includes("Charts") === true,
  extra = [],
  ...options
}: Options & {
  at?: string;
  hooks?: HookItem[];
  ready?: () => boolean;
  /** More pages beside the settings page, at their own routes. */
  extra?: Array<{ path: string; element: ReactElement }>;
} = {}) {
  const server = agentServer(undefined, {
    library: [CHARTS, NOTES_KIT],
    workbenches: [workbench("board", "board", "Board"), workbench("todo", "Todo")],
    parts: {
      skills: [CHART, NOTES],
      hooks,
      mcpServers: [MCP],
      receipts: [{ name: "board", plugin: "charts", version: "1" }],
    },
    ...options,
  });
  const router = await mountAgentApp(h(AgentSettingsPage), { at, extra });
  await waitFor(ready);
  return { server, router };
}

/** One of the sub-page switch's options (a kit `Segmented`'s radios), by its label. */
export function subPageButton(label: string): HTMLElement {
  const group = document.querySelector(
    `[role="radiogroup"][aria-label="${en.agentPlugins.subNav}"]`,
  );
  const found = [...(group?.querySelectorAll<HTMLElement>('[role="radio"]') ?? [])].find(
    (b) => b.textContent?.trim() === label,
  );
  if (found === undefined) throw new Error(`no sub-page named ${JSON.stringify(label)}`);
  return found;
}

/** The list rows on screen (kit `Item`s in an `ItemGroup`). */
const listRows = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>('[role="listitem"]'),
];

/** The list row whose title is `name`. */
export function rowOf(name: string): HTMLElement {
  const found = listRows().find((row) =>
    [...row.querySelectorAll("span")].some(
      (span) => span.children.length === 0 && span.textContent?.trim() === name,
    ),
  );
  if (found === undefined) throw new Error(`no row named ${JSON.stringify(name)}`);
  return found;
}

/** The plugin rows of the page, every card's; a detail dialog lists parts in rows of the same kind. */
const pluginRows = (): HTMLElement[] =>
  [
    ...document.querySelectorAll<HTMLElement>(
      '[role="list"][aria-label] > [data-slot="item"][role="listitem"]',
    ),
  ].filter((row) => row.closest('[role="dialog"]') === null);

/** A plugin row's name: its button, which opens the detail. */
export const pluginRowButton = (title: string): HTMLButtonElement =>
  pluginRow(title).querySelector("button")!;

/** The plugin row named `title` (the plugin's display name), or null when none is listed. */
export function findPluginRow(title: string): HTMLElement | null {
  return (
    pluginRows().find((row) => row.querySelector("button")?.textContent?.trim() === title) ?? null
  );
}

/** The plugin row named `title`. */
export function pluginRow(title: string): HTMLElement {
  const found = findPluginRow(title);
  if (found === null) throw new Error(`no plugin row named ${JSON.stringify(title)}`);
  return found;
}

/** Types into the plugins' search box: what the Agent does not carry is listed only then. */
export async function searchPlugins(text: string): Promise<void> {
  await type(field(en.plugins.searchPlaceholder), text);
}

/** The names of the plugin rows on screen, top to bottom. */
export const pluginRowTitles = (): string[] =>
  pluginRows().map((row) => row.querySelector("button")?.textContent?.trim() ?? "");

/** The titles over the cards of plugin rows on screen, which only a search has. */
export const sectionTitles = (): string[] =>
  [...document.querySelectorAll('[data-slot="inset-group-label"]')].map(
    (title) => title.textContent?.trim() ?? "",
  );

/** The title of the section (Installed / Available) a plugin's row is listed in. */
export function sectionOf(title: string): string | undefined {
  return pluginRow(title).closest('[role="list"]')?.getAttribute("aria-label") ?? undefined;
}

/** The "More" menu button at the end of the row named `name`. */
export const rowMenuButton = (name: string): HTMLButtonElement =>
  button(`${en.workbenches.more} ${name}`);

/** Opens the "More" menu of the row named `name` and presses its item `item`. */
export async function pressRowMenu(name: string, item: string): Promise<void> {
  await pressAll(rowMenuButton(name));
  await pressAll(menuItem(item));
}

/** A press as the pointer delivers it, pointer events included (what the kit's menus listen to). */
async function pressAll(element: Element): Promise<void> {
  await run(() => {
    for (const kind of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
      const Event =
        kind.startsWith("pointer") && typeof PointerEvent === "function"
          ? PointerEvent
          : MouseEvent;
      element.dispatchEvent(new Event(kind, { bubbles: true, cancelable: true, button: 0 }));
    }
  });
}

/** The kit switch (a `role="switch"` span) whose accessible name is `label`. */
export function switchNamed(label: string): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>('[role="switch"]')].find(
    (s) => s.getAttribute("aria-label") === label,
  );
  if (found === undefined) throw new Error(`no switch named ${JSON.stringify(label)}`);
  return found;
}

/** Whether a kit switch is greyed. */
export const switchOff = (control: HTMLElement): boolean =>
  control.getAttribute("aria-disabled") === "true" || control.hasAttribute("data-disabled");

/** Every DELETE the page sent, by path. */
export const deletes = (server: ReturnType<typeof agentServer>) =>
  server
    .writes()
    .filter((r) => r.method === "DELETE")
    .map((r) => r.path);

/** The toasts on screen, by kind. */
export const toasts = (kind: "success" | "error") => [
  ...heard.filter(([said]) => said === kind).map(([, text]) => text),
  // A failed request still says so in the older library's store.
  ...toastStore
    .getState()
    .items.filter((item) => item.kind === kind)
    .map((item) => item.text),
];
let heard: ReturnType<typeof hearToasts> = [];
beforeEach(() => {
  heard = hearToasts();
});
