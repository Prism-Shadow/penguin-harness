/**
 * Guard: no built-in plugin's description is a wall of text.
 *
 * A plugin's detail page shows its full description under About: `description` in its
 * package.json in English, its plugin library card's `descriptionZh` in Chinese. The Plugins page
 * shows the card's `shortDescription` / `shortDescriptionZh`. Each is held to the dictionaries'
 * cap, weighed the same way (helpers/copy-weight.ts): a CJK character counts as
 * {@link CJK_WEIGHT} characters.
 *
 * - A description longer than {@link CAP} fails, naming its plugin, its field, its file and line,
 *   and its weight.
 * - A description on {@link PRECISE} is long because the behaviour it explains is precise (what a
 *   plugin may touch, what an admin has to turn on). Every one on the list is still over the cap,
 *   so the list cannot rot.
 *
 * The card is read from the plugin's src/index.ts, parsed rather than imported: the objects in the
 * `PluginLibraryModule.cards` array its `@Component` declares. A field whose value branches
 * (`a ? "…" : "…"`) yields each branch.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { CAP, CJK_WEIGHT, textOf, weigh } from "./helpers/copy-weight";
import { REPO_ROOT } from "./helpers/roots";

const PLUGINS = "plugins";

/** The card fields a person reads: the Chinese full description and both short ones. */
const CARD_FIELDS: ReadonlySet<string> = new Set([
  "descriptionZh",
  "shortDescription",
  "shortDescriptionZh",
]);

/**
 * Descriptions allowed past the cap, as `<plugin>.<field>`, each because the behaviour it
 * explains is precise. A new one needs a reason of the same kind.
 */
const PRECISE: ReadonlySet<string> = new Set<string>([]);

interface Description {
  plugin: string;
  field: string;
  file: string;
  line: number;
  weight: number;
}

/** The English full description from a plugin's package.json. */
function packageDescription(plugin: string, file: string, source: string): Description[] {
  const description: unknown = JSON.parse(source).description;
  if (typeof description !== "string") return [];
  const line = source.slice(0, source.indexOf('"description"')).split("\n").length;
  return [{ plugin, field: "description", file, line, weight: weigh(description) }];
}

/** Every string a card field can show, from each card in `PluginLibraryModule.cards`. */
function cardDescriptions(plugin: string, file: string, source: string): Description[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const found: Description[] = [];
  const collect = (field: string, node: ts.Node): void => {
    const text = ts.isExpression(node) ? textOf(node) : undefined;
    if (text === undefined) {
      ts.forEachChild(node, (child) => collect(field, child));
      return;
    }
    const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
    found.push({ plugin, field, file, line, weight: weigh(text) });
  };
  const visit = (node: ts.Node): void => {
    if (
      ts.isPropertyAssignment(node) &&
      ts.isStringLiteral(node.name) &&
      node.name.text === "PluginLibraryModule.cards" &&
      ts.isArrayLiteralExpression(node.initializer)
    ) {
      for (const card of node.initializer.elements) {
        if (!ts.isObjectLiteralExpression(card)) continue;
        for (const prop of card.properties) {
          if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) continue;
          if (CARD_FIELDS.has(prop.name.text)) collect(prop.name.text, prop.initializer);
        }
      }
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

/** Every built-in plugin directory that is a package. */
const PLUGIN_NAMES = readdirSync(join(REPO_ROOT, PLUGINS), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .filter((name) => existsSync(join(REPO_ROOT, PLUGINS, name, "package.json")))
  .sort();

function read(file: string): string {
  return readFileSync(join(REPO_ROOT, file), "utf8");
}

const DESCRIPTIONS = PLUGIN_NAMES.flatMap((plugin) => {
  const pkg = `${PLUGINS}/${plugin}/package.json`;
  const index = `${PLUGINS}/${plugin}/src/index.ts`;
  return [
    ...packageDescription(plugin, pkg, read(pkg)),
    ...(existsSync(join(REPO_ROOT, index)) ? cardDescriptions(plugin, index, read(index)) : []),
  ];
});

const keyOf = (d: Description): string => `${d.plugin}.${d.field}`;

/** The descriptions over the cap and not on {@link PRECISE}, as the failure lists them. */
function walls(descriptions: readonly Description[]): string[] {
  return descriptions
    .filter((d) => d.weight > CAP && !PRECISE.has(keyOf(d)))
    .map((d) => `${keyOf(d)} (${d.file}:${d.line}): ${Math.round(d.weight)} > ${CAP}`);
}

describe("built-in plugin description length", () => {
  it("reads every plugin's package description and its card's descriptions", () => {
    expect(PLUGIN_NAMES.length).toBeGreaterThan(10);
    for (const plugin of PLUGIN_NAMES) {
      const fields = new Set(DESCRIPTIONS.filter((d) => d.plugin === plugin).map((d) => d.field));
      expect(fields, plugin).toContain("description");
      expect(fields, plugin).toContain("shortDescription");
    }
  });

  it("keeps every description under the cap, unless the behaviour it explains is precise", () => {
    expect(
      walls(DESCRIPTIONS),
      "Say what the plugin does in a sentence or two, move the rest into its README or docs, " +
        "and change the English (package.json) and the Chinese (the card) together. Only " +
        "precise behaviour goes on PRECISE, with its reason.",
    ).toEqual([]);
  });

  it("keeps the precise list real (guards it against rot)", () => {
    const over = new Set(DESCRIPTIONS.filter((d) => d.weight > CAP).map(keyOf));
    for (const key of PRECISE) expect(over, `${key} is no longer over the cap`).toContain(key);
  });

  it("reports an over-long description in either language, and only that one", () => {
    const zh = "说明".repeat(61); // 122 CJK characters: 305
    const card = `@Component({ contributes: { "PluginLibraryModule.cards": [{
      id: "probe.card",
      descriptionZh: "${zh}",
      shortDescription: on ? "${"x".repeat(301)}" : "short",
      shortDescriptionZh: "短",
    }] } })
    class Probe {}`;
    const pkg = JSON.stringify({ name: "probe", description: "y".repeat(300) }, null, 2);
    const found = [
      ...packageDescription("probe", "probe/package.json", pkg),
      ...cardDescriptions("probe", "probe/src/index.ts", card),
    ];
    expect(found.map(keyOf)).toEqual([
      "probe.description",
      "probe.descriptionZh",
      "probe.shortDescription",
      "probe.shortDescription",
      "probe.shortDescriptionZh",
    ]);
    expect(walls(found)).toEqual([
      `probe.descriptionZh (probe/src/index.ts:3): ${122 * CJK_WEIGHT} > ${CAP}`,
      `probe.shortDescription (probe/src/index.ts:4): 301 > ${CAP}`,
    ]);
  });
});
