/**
 * Where each official plugin takes effect after an installation, read from the code that decides it:
 *
 * - what is shipped: the plugins `packages/server` lists, pinned release packages included (the
 *   library), and every public package of `plugins/` with a code entry (scripts/build-plugins.mjs)
 * - the default Agent: a plugin of the library with something to install into an Agent, unless its
 *   card says `preinstall: false` (`loadPreinstalledPlugins`)
 * - the system Agent: the pages with `app`, named by the page; all of them, so a plugin with one
 *   may stand under the default Agent as well. After them what else the product switches on by
 *   itself: the plugin that the support Agent's preset names (`builtinProjectAgentPresets`), and a
 *   server module whose card says `preinstall: true`, which runs in every Project
 *   (library/plugin/src/preinstall.ts)
 *
 * What this file cannot read, or finds no group for, is an error.
 */
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import type { ExtractedData } from "../../references/src/types";
import { pluginSlots } from "./extract/found";
import { readPinnedPlugins } from "./extract/workspaces";
import type { Legend, LegendEntry, MapEdge, ShippedPlugin, ShippedPlugins } from "./types";

const SCOPE = "@penguinharness/";
/** Where the map has them. */
const PLUGINS = "extensions/plugins";
const COMMANDS = "entrances/cli/";
const PRESETS = "packages/core/src/state/builtin-agents.ts";
/** What an install writes into an Agent (packages/core/src/plugin/kinds.ts). */
const INSTALLED = ["skills", "hooks", "mcpServers", "workbenches"].map(
  (slot) => `PluginLibraryModule.${slot}`,
);
const PAGES = ["WebAppModule.pages", "WebModule.pages"];

type Contribution = Record<string, unknown>;
type Slots = ReadonlyMap<string, Contribution[]>;

interface Manifest {
  name?: string;
  private?: boolean;
  main?: string;
  exports?: unknown;
  dependencies?: Record<string, string>;
}

const readJson = <T>(file: string): T => JSON.parse(fs.readFileSync(file, "utf8")) as T;

/** What a built package contributes, from the table its build wrote. */
function slotsOfPackage(dir: string): Slots {
  const { modules } = readJson<{
    modules: Record<string, { contributes?: Record<string, Contribution[]> }>;
  }>(path.join(dir, "ifaces.json"));
  const slots = new Map<string, Contribution[]>();
  for (const { contributes = {} } of Object.values(modules))
    for (const [slot, entries] of Object.entries(contributes))
      slots.set(slot, [...(slots.get(slot) ?? []), ...entries]);
  return slots;
}

/** The support Agent's plugins, once the presets are what the groups take them for. */
function readPresets(repo: string, errors: string[]): string[] {
  const text = fs.readFileSync(path.join(repo, PRESETS), "utf8");
  const agents = new Set<string>();
  const named: string[] = [];
  const calls = new Set<string>();
  const lists = new Map<string, string>();
  const visit = (node: ts.Node, within: string): void => {
    const scope = ts.isFunctionDeclaration(node) && node.name ? node.name.text : within;
    if (ts.isPropertyAssignment(node)) {
      const name = node.name.getText();
      const value = node.initializer.getText();
      if (name === "agentId" && scope === "builtinProjectAgentPresets") agents.add(value);
      if (name === "plugins") lists.set(scope, value);
    }
    if (ts.isCallExpression(node)) {
      const name = node.expression.getText();
      calls.add(name);
      const [first] = node.arguments;
      if (name === "libraryPlugin" && first && ts.isStringLiteralLike(first))
        named.push(first.text);
    }
    ts.forEachChild(node, (child) => visit(child, scope));
  };
  visit(ts.createSourceFile(PRESETS, text, ts.ScriptTarget.Latest, true), "");

  const known = ["DEFAULT_AGENT_ID", "SUPPORT_AGENT_ID", "SYSTEM_AGENT_ID"];
  for (const agent of agents)
    if (!known.includes(agent))
      errors.push(`the official plugins: no group for the Agent ${agent} of ${PRESETS}`);
  if (!calls.has("loadPreinstalledPlugins") || named.length === 0 || agents.size === 0)
    errors.push(`the official plugins: cannot read which plugins ${PRESETS} installs`);
  if (lists.get("systemAgentPreset") !== "[]")
    errors.push(`the official plugins: the system Agent of ${PRESETS} no longer has no plugin`);
  return named;
}

export function readShipped(
  repo: string,
  data: Pick<ExtractedData, "modules" | "components">,
): { shipped: ShippedPlugins; errors: string[]; omissions: string[] } {
  const errors: string[] = [];
  const omissions: string[] = [];
  const shipped: ShippedPlugins = {
    "default-agent": [],
    "system-agent": [],
    "on-demand": [],
  };
  const named = (id: string, title: unknown, titleZh: unknown, place: string): ShippedPlugin => {
    if (typeof title !== "string") errors.push(`the official plugins: ${id} has no title`);
    const en = String(title);
    return {
      id,
      title: { zh: typeof titleZh === "string" ? titleZh : en, en },
      entries: [place],
    };
  };

  const apps = new Map<string, { page: Contribution; order: number }>();
  for (const { contributes, file } of [...data.modules, ...data.components])
    for (const page of PAGES.flatMap((slot) => (contributes[slot] ?? []) as Contribution[])) {
      const { app, released } = page as { app?: { order: number }; released?: boolean };
      const [root, short] = file.split("/");
      if (app === undefined || released === false) continue;
      if (apps.has(`${root}/${short}`))
        errors.push(`the official plugins: ${root}/${short} has two system apps, one name`);
      apps.set(`${root}/${short}`, { page, order: app.order });
    }

  const support = readPresets(repo, errors);
  const server = path.join(repo, "packages/server");
  const { dependencies = {} } = readJson<Manifest>(path.join(server, "package.json"));
  const library = new Set(
    Object.keys(dependencies)
      .filter((name) => name.startsWith(SCOPE))
      .map((name) => name.slice(SCOPE.length)),
  );
  const slotsOf = pluginSlots(data as ExtractedData);
  const plugins = new Map<string, { slots: Slots; module: boolean }>();
  for (const short of fs.readdirSync(path.join(repo, "plugins")).sort()) {
    const manifest = path.join(repo, "plugins", short, "package.json");
    if (!fs.existsSync(manifest)) continue;
    const pkg = readJson<Manifest>(manifest);
    const module = !pkg.private && (pkg.main !== undefined || pkg.exports !== undefined);
    if (!module && !library.has(short)) {
      if (!pkg.private) omissions.push(`plugins/${short} comes with no installation`);
      continue;
    }
    plugins.set(short, { slots: slotsOf.get(short) ?? new Map(), module });
  }
  for (const short of library)
    if (!plugins.has(short)) errors.push(`the official plugins: there is no plugins/${short}`);
  for (const { short } of readPinnedPlugins(repo)) {
    library.add(short);
    const dir = path.join(server, "node_modules", SCOPE, short);
    try {
      const pkg = readJson<Manifest>(path.join(dir, "package.json"));
      const module = pkg.main !== undefined || pkg.exports !== undefined;
      plugins.set(short, { slots: slotsOfPackage(dir), module });
    } catch (error) {
      errors.push(`the official plugins: cannot read ${short}, is it installed? ${String(error)}`);
    }
  }
  for (const short of support)
    if (!library.has(short))
      errors.push(`the official plugins: the support Agent's ${short} is not shipped`);

  for (const short of [...plugins.keys()].sort()) {
    const { slots, module } = plugins.get(short)!;
    const card = slots.get("PluginLibraryModule.cards")?.[0];
    if (card === undefined) {
      errors.push(`the official plugins: ${short} has no card to read`);
      continue;
    }
    const { preinstall, defaultInstall } = card;
    if (![undefined, true, false].includes(preinstall as undefined) || defaultInstall)
      errors.push(`the official plugins: no group for what the card of ${short} says`);
    const installs = library.has(short) && INSTALLED.some((slot) => slots.get(slot)?.length);
    const group =
      installs && preinstall !== false
        ? "default-agent"
        : apps.has(`plugins/${short}`)
          ? null
          : support.includes(short) || (module && preinstall === true)
            ? "system-agent"
            : "on-demand";
    if (group) shipped[group].push(named(short, card.title, card.titleZh, `${PLUGINS}/${short}`));
  }
  const opened = [...apps]
    .sort(([, a], [, b]) => a.order - b.order)
    .map(([dir, { page }]) => {
      const [root, short] = dir.split("/") as [string, string];
      const place = `${root === "plugins" ? PLUGINS : "libraries"}/${short}`;
      return named(short, page.title, page.titleZh, place);
    });
  shipped["system-agent"].unshift(...opened);
  return { shipped, errors, omissions };
}

/** Each plugin with what it has in the trees: its own place, and the commands it brings. */
export function withEntries(
  shipped: ShippedPlugins,
  legends: readonly Legend[],
  edges: readonly MapEdge[],
): ShippedPlugins {
  const shown = new Set<string>();
  const add = (entries: readonly LegendEntry[]) => {
    for (const { id, children = [] } of entries) {
      shown.add(id);
      add(children);
    }
  };
  for (const { entries } of legends) add(entries);
  const commands = edges.filter(({ from, kind }) => kind === "uses" && from.startsWith(COMMANDS));
  const complete = (plugin: ShippedPlugin): ShippedPlugin => ({
    ...plugin,
    entries: plugin.entries
      .flatMap((place) => [
        place,
        ...commands.filter(({ to }) => to === place).map(({ from }) => from),
      ])
      .filter((id) => shown.has(id)),
  });
  return Object.fromEntries(
    Object.entries(shipped).map(([group, plugins]) => [group, plugins.map(complete)]),
  ) as ShippedPlugins;
}
