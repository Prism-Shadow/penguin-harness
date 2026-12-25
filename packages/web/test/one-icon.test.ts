/**
 * One thing has one icon (packages/kit/DESIGN.md, Iconography): an app, a tool of the dock and a
 * plugin are drawn by their full-colour icon wherever they are named, in lists, menus, tabs and
 * cards alike, and a plugin without a drawing of its own gets one fallback, the same everywhere.
 *
 * Three components draw them, all over the kit's `AppIcon`: `PluginIcon` (a plugin), `ToolIcon` (a
 * dock tool) and `TileIcon` (an app of the App Center). What this guard holds is the ways around
 * them, read from the real JSX with the TypeScript parser:
 *
 * - Some glyphs are the sign for a kind: a puzzle piece for plugins, an anvil for workbenches, a
 *   plug for MCP servers and connections. None ever stands for one plugin or one app. A file that
 *   draws one, under whatever name it imports it, is listed below with what it stands for there.
 * - A plugin's or an app's own pictures (`colorIcon`, a plugin's `icon`) are read by the
 *   components that draw them and by the code that carries them, never drawn elsewhere: not in an
 *   `<img>`, not as a Skill's tile, not by the drawings of the Settings pages.
 * - The dock draws a panel's `icon` (its line glyph) through `ToolIcon` alone, so a tool that has
 *   a drawing cannot be shown by its glyph.
 * - `AppIcon` itself is used by those components and by the few files listed, each for a thing
 *   that is none of the three.
 *
 * The guard is held to its own word by a line of each kind it must refuse (BREACHES).
 *
 * What each place then draws is held by the suites that render it: the Agent's plugins
 * (agent-plugin-icons.test.ts), the dock (library/session dock-start-page.test.ts), Settings
 * (library/setting plugin-icons.test.ts) and the market (library/plugin plugin-cover.test.ts).
 */
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { expectEveryRootScanned, isAppFile, scanSources } from "./helpers/roots";

const SCAN = scanSources([".ts", ".tsx"]);
const FILES = SCAN.files.filter((file) => isAppFile(file) && !/\/test\//.test(file.id));

type Listed = Readonly<Record<string, string>>;

/** The signs for a kind, by the name the icon sets export them under, and where each stands for it. */
const SIGNS: Readonly<Record<string, Listed>> = {
  Puzzle: {
    "library/agent/src/web/agents/agent-plugins-page.tsx": "an empty plugin list",
    "library/agent/src/web/agents/agents-page.tsx": "how many plugins an Agent has",
    "library/setting/src/web/settings-kit.tsx": "the Plugins category and contributed pages",
    "library/workbench/src/web/app-center/app-icon-of.tsx": "the registry names of glyphs",
    "packages/web/src/components/ui/group-list.tsx": "the registry names of glyphs",
    "packages/web/src/web-app/sidebar/nav-icon.tsx": "the sidebar's Plugins entry",
    "plugins/backup/src/web/backup-section.tsx": "the plugins a backup holds",
    "plugins/browser-automation/src/web/chrome-extension-section.tsx": "Chrome's extension",
    "plugins/browser-automation/src/web/pairing-dialog.tsx": "Chrome's extension",
  },
  Anvil: {
    "library/agent/src/web/agents/agents-page.tsx": "how many workbenches an Agent has",
    "library/agent/src/web/agents/plugins-tab.tsx": "an empty workbench list",
    "packages/web/src/lib/named-icons.ts": "the registry names of glyphs",
    "packages/web/src/lib/session-source-mark.ts": "a chat some workbench started",
  },
  Plug: {
    "library/agent/src/web/agents/agent-plugin-actions.tsx": "an MCP server",
    "library/agent/src/web/agents/agent-plugin-detail.tsx": "an MCP server",
    "library/agent/src/web/agents/agents-page.tsx": "how many MCP servers an Agent has",
    "library/agent/src/web/agents/mcp-server-dialog.tsx": "connecting an MCP server",
    "library/agent/src/web/agents/mcp-servers-section.tsx": "an MCP server",
    "library/machine/src/web/machine-detail-view.ts": "connecting a machine",
    "library/plugin/src/web/plugin-detail.tsx": "an MCP server",
    "library/plugin/src/web/plugin-mcp.tsx": "an MCP server",
    "library/setting/src/web/settings-kit.tsx": "a contributed page about a connection",
    "library/trace/src/web/traces/trace-event-row.tsx": "an MCP server connecting",
    "library/workspace/src/web/workspace-finder.tsx": "a removable disk",
    "packages/web/src/lib/named-icons.ts": "the registry names of glyphs",
    "packages/web/src/lib/session-source-mark.ts": "a chat the API started",
    "plugins/browser-automation/src/web/browser-section.tsx": "the browser's connection",
    "plugins/browser-automation/src/web/chrome-status-row.tsx": "the browser's connection",
    "plugins/browser-automation/src/web/chrome-surface.tsx": "the browser's connection",
  },
};

/** Who reads a full-colour icon to draw it, and who only carries it to them. */
const COLOR_ICON_READERS: Listed = {
  "packages/web/src/components/ui/plugin-icon.tsx": "draws a plugin",
  "library/workbench/src/web/app-center/app-tile.tsx": "draws an app",
  "library/plugin/src/web/plugin-market.ts": "picks a row's pictures for PluginIcon",
  "library/plugin/src/web/plugin-marks.tsx": "picks a row's pictures for PluginIcon",
  "library/plugin/src/web/plugin-cover.tsx": "names the cover's kind",
  "library/session/src/web/dock/dock-state.ts": "keeps what TileIcon draws a tab's app from",
  "library/session/src/web/session-list/main-sidebar-apps.tsx": "hands a sidebar row to TileIcon",
  "library/session/src/web/session-list/use-sidebar-apps.ts": "reads a sidebar row's app",
  "packages/web/src/api/machine-icons.ts": "re-roots a machine's icons",
  "packages/web/src/lib/workbench-shortcut.ts": "reads a workbench as a shortcut for TileIcon",
};

/**
 * Who draws the kit's `AppIcon` directly. No row among the line icons of a settings list: one list has
 * one kind of icon, also where a row opens an app (the Cost Center; owner 2026-12-24).
 */
const APP_ICON_USERS: Listed = {
  "packages/web/src/components/ui/plugin-icon.tsx": "a plugin",
  "library/session/src/web/dock/tool-icon.tsx": "a dock tool",
  "library/workbench/src/web/app-center/app-tile.tsx": "an app",
  "library/workbench/src/web/app-center/remote-apps-folder.tsx": "the Machines app, on its folder",
  "packages/web/src/web-app/sidebar/nav-icon.tsx": "a page of the sidebar and the search",
  "library/organization/src/web/company/org-switcher.tsx": "an organization's mark",
  "library/agent/src/web/ai-create/ai-create-panel.tsx": "an example's idea",
  "library/session/src/web/schedules/schedule-suggestions.tsx": "a suggested schedule's idea",
};

/** The one component that draws a Skill's own picture. */
const SKILL_ICON = "library/agent/src/web/skills/skill-icon-view.tsx";

const DOCK = "library/session/src/web/dock/";
/** The dock's one drawer of a panel's glyph. */
const TOOL_ICON = `${DOCK}tool-icon.tsx`;
/** The dock's glyphs that are a command's, not a tool's. */
const DOCK_COMMANDS: ReadonlySet<string> = new Set(["hide"]);

/** What names one plugin where its picture is read: `plugin.icon`, `row.plugin?.icon`. */
const ONE_PLUGIN = /plugin/i;

/** Each way round the three components in one file, as `<what>:<line>`. */
function breaches(id: string, text: string): string[] {
  if (!/Puzzle|Anvil|Plug|puzzle|pluginDrawing|colorIcon|AppIcon|\bicon\b/.test(text)) return [];
  const kind = id.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(id, text, ts.ScriptTarget.Latest, true, kind);
  const found: string[] = [];
  const report = (what: string, node: ts.Node) =>
    found.push(`${what}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
  const signOf = (name: string) => {
    const stem = /^(?:Lucide)?(Puzzle|Anvil|Plug)(?:2|Zap)?(?:Icon)?$/.exec(name)?.[1];
    return stem !== undefined && !(id in SIGNS[stem]!) ? stem.toLowerCase() : undefined;
  };
  /** The names this file gives the signs it imports, whatever the sets call them. */
  const signs = new Map<string, string>();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const from = (statement.moduleSpecifier as ts.StringLiteral).text;
    const names = statement.importClause?.namedBindings;
    if (!/^(lucide-react|kubai-icons-react)/.test(from) || !names || !ts.isNamedImports(names))
      continue;
    for (const { name, propertyName } of names.elements) {
      const sign = signOf((propertyName ?? name).text);
      if (sign !== undefined) signs.set(name.text, sign);
    }
  }
  const attribute = (node: ts.JsxOpeningLikeElement, name: string) => {
    const found = node.attributes.properties.find(
      (p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText() === name,
    );
    const value = found?.initializer;
    return value && ts.isJsxExpression(value) ? value.expression : value;
  };
  /** Whether an expression reads one plugin's own picture. */
  const plugins = (node: ts.Expression | undefined): boolean =>
    node !== undefined &&
    /\bicon\b/.test(node.getText()) &&
    ONE_PLUGIN.test(node.getText().split(/\??\.icon\b/)[0]!);
  const inDock = id.startsWith(DOCK) && id !== TOOL_ICON;
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isIdentifier(node)) {
      const sign = signs.get(node.text);
      if (sign !== undefined) report(sign, node);
      // The Settings pages once had a table of drawings for plugins.
      if (node.text === "pluginDrawing") report("page drawing", node);
    }
    if (ts.isPropertyAccessExpression(node)) {
      const sign = /Icon$/.test(node.name.text) ? signOf(node.name.text) : undefined;
      if (sign !== undefined) report(sign, node);
      if (node.name.text === "colorIcon" && !(id in COLOR_ICON_READERS)) report("colorIcon", node);
    }
    if (
      ts.isBindingElement(node) &&
      (node.propertyName ?? node.name).getText() === "colorIcon" &&
      !(id in COLOR_ICON_READERS)
    )
      report("colorIcon", node);
    if (
      inDock &&
      ts.isVariableDeclaration(node) &&
      /^[A-Z]/.test(node.name.getText()) &&
      node.initializer !== undefined &&
      ts.isPropertyAccessExpression(node.initializer) &&
      node.initializer.name.text === "icon" &&
      !DOCK_COMMANDS.has(node.initializer.expression.getText())
    )
      report("dock glyph", node);
    if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
      const tag = node.tagName.getText();
      if (tag === "AppIcon" && !(id in APP_ICON_USERS)) report("AppIcon", node);
      if (inDock && /\.icon$/.test(tag)) report("dock glyph", node);
      if (/^PageIcon/.test(tag) || tag === "SubPageHero") {
        const name = attribute(node, tag === "SubPageHero" ? "icon" : "name");
        if (name && ts.isStringLiteral(name) && name.text === "puzzle") report("puzzle", node);
      }
      if (/^Skill(Tile|Icon)$/.test(tag) && plugins(attribute(node, "icon")))
        report("plugin picture", node);
      if (tag === "img" && id !== SKILL_ICON && plugins(attribute(node, "src")))
        report("plugin picture", node);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** A line of each kind the guard must refuse, in the file where it would be written. */
const BREACHES: ReadonlyArray<readonly [what: string, code: string, file?: string]> = [
  ["puzzle", `import { PuzzleIcon } from "lucide-react"; const x = <PuzzleIcon />;`],
  ["puzzle", `import { Puzzle } from "lucide-react"; const x = <Puzzle />;`],
  ["puzzle", `import { PuzzleIcon as X } from "lucide-react"; const x = <X />;`],
  ["puzzle", `import * as Line from "kubai-icons-react/line"; const x = <Line.PuzzleIcon />;`],
  ["puzzle", `const x = <PageIconMark name="puzzle" />;`],
  ["page drawing", `const x = <PageIconMark name={pluginDrawing(page.package)} />;`],
  ["anvil", `import { AnvilIcon } from "lucide-react"; const x = <FactRow icon={AnvilIcon} />;`],
  ["plug", `import { PlugIcon } from "lucide-react"; const x = <PlugIcon />;`],
  ["colorIcon", `const x = <img src={row.colorIcon.url} />;`],
  ["colorIcon", `const { colorIcon } = plugin;`],
  ["plugin picture", `const x = <img src={plugin.icon.url} />;`],
  ["plugin picture", `const x = <SkillTile icon={row.plugin?.icon} name="a" />;`],
  ["AppIcon", `const x = <AppIcon app="models" />;`],
  ["dock glyph", `const x = <definition.icon />;`, `${DOCK}new-place.tsx`],
  ["dock glyph", `const Glyph = definition.icon; const x = <Glyph />;`, `${DOCK}new-place.tsx`],
];

describe("one icon for one thing", () => {
  it("scans every root", () => {
    expectEveryRootScanned(SCAN);
  });

  it("draws an app, a tool and a plugin by its icon alone", () => {
    const found = FILES.flatMap(({ id, text }) => breaches(id, text).map((b) => `${id} ${b}`));
    expect(found).toEqual([]);
  });

  for (const [what, code, file = "library/x/src/web/new-place.tsx"] of BREACHES)
    it(`refuses a ${what} in ${code}`, () => {
      expect(breaches(file, code)).toContain(`${what}:1`);
    });

  it("lets the pictures of a Skill, a page and a command be", () => {
    const own = `const x = <><SkillTile icon={skill.icon} /><img src={image.url} /><PageIconMark name={category} /></>;`;
    expect(breaches("library/x/src/web/new-place.tsx", own)).toEqual([]);
    expect(breaches(`${DOCK}new-place.tsx`, `const Hide = hide?.icon;`)).toEqual([]);
  });

  it("lists no file that is gone", () => {
    const ids = new Set(FILES.map((file) => file.id));
    const listed = [...Object.values(SIGNS), COLOR_ICON_READERS, APP_ICON_USERS];
    expect(listed.flatMap(Object.keys).filter((id) => !ids.has(id))).toEqual([]);
  });
});
