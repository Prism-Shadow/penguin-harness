#!/usr/bin/env node
/**
 * Writes the penguin-plugin Skill's `reference/components.md`: what a workbench page builds with,
 * every prop of each component and the `--ui-*` variables, short enough to be read whole.
 *
 * An Agent reads it before it writes a page. The package's full declarations reach it only with
 * the first load of one (`.harness/ui/`), and are 600 KB long. Both come from the same sources:
 * this reads `src/index.ts` with TypeScript's checker, so it needs no build.
 *
 * Usage: node packages/ui/scripts/gen-page-components.mjs
 * test/page-components.test.ts fails while the file differs from what this writes.
 */
import { writeFileSync } from "node:fs";
import { basename, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const PKG = join(import.meta.dirname, "..");
const SRC = join(PKG, "src") + sep;
export const TARGET = join(
  PKG,
  "../../plugins/agent-development/skills/penguin-plugin/reference/components.md",
);

/** What pages are made of. Parts of the app itself (its sidebar, chat, dock) stay out. */
const GROUPS = {
  "Buttons and links": ["Button", "IconButton", "Link", "CopyButton"],
  Forms: [
    "Field",
    "FieldError",
    "Input",
    "NumberInput",
    "Textarea",
    "SearchInput",
    "DateField",
    "DateRangeField",
    "TimeField",
    "Select",
    "MenuSelect",
    "Segmented",
    "Checkbox",
    "Switch",
    "RadioGroup",
    "Slider",
  ],
  "Lists, tables and cards": [
    "Card",
    "CardHeader",
    "RuledSection",
    "ListRow",
    "Table",
    "TableHead",
    "TableBody",
    "TableRow",
    "TableHeaderCell",
    "TableCell",
    "KeyValue",
    "KeyValueRow",
    "StatTile",
    "Pager",
    "Tabs",
  ],
  Charts: [
    "BarChart",
    "LineChart",
    "HBarChart",
    "PieChart",
    "Sparkline",
    "UsageBar",
    "Legend",
    "useChartWidth",
  ],
  "States and messages": [
    "Badge",
    "Dot",
    "Count",
    "Notice",
    "EmptyState",
    "LoadFailed",
    "Spinner",
    "Skeleton",
    "ProgressBar",
    "Toaster",
    "toastSuccess",
    "toastError",
  ],
  "Dialogs, menus and hints": [
    "Modal",
    "ConfirmModal",
    "Drawer",
    "Dropdown",
    "MenuItem",
    "Tooltip",
    "InfoPopover",
  ],
  Text: ["Heading", "Text", "Prose", "InlineCode", "Kbd"],
};
/** The variables (groups of src/tokens.ts) a page's own stylesheet reads, and which of a group. */
const TOKENS = {
  Surfaces: ["color-surfaces", /canvas|surface|inset|fill/],
  Text: ["color-text", /fg/],
  Lines: ["color-lines", /./],
  Accent: ["color-accent", /./],
  "Tones (`<tone>` is a ToneName)": ["color-tones", /./],
  Charts: ["chart", /-(\d|ref|grid|axis|bar-fill|bar-radius|line-width)$/],
  Corners: ["shape", /radius/],
  Shadows: ["elevation", /shadow-(flat|raised|overlay)/],
  Fonts: ["type-families", /./],
  "Text sizes": ["type-scale", /text-(body|small|caption)/],
};
/** Types a page seldom needs: named, not explained. */
const UNEXPLAINED = new Set(["ErrorReport", "RevealArrival"]);

const INTRO = `# Components for a page in TSX

What a page imports from \`@prismshadow/penguin-ui\` most often, with every prop. Read it whole
before you write a page, and don't look for the package's source: it isn't on the user's machine.
After the first load of a \`.tsx\`, \`.harness/ui/\` holds the rest and the exact types of the server
you run on; where the two differ, that server is right.

- \`…attributes\`: the element's usual attributes as well (\`onClick\`, \`style\`, \`aria-label\`).
  \`className?\` is a string; a component without either takes none.
- \`glyph\` and \`icon\` take a drawing, not a name: \`ICONS.search\` (*Icons*).
- A chart's \`width\` is in pixels: \`const [ref, width] = useChartWidth()\`, with \`ref\` on the
  \`<div>\` around it. Charts have no click handler: put a control beside one.
- \`T\`, \`K\` and \`V\` are the page's own string types, inferred from the value.
`;

const printer = ts.createPrinter({ removeComments: true });
const FULL =
  ts.TypeFormatFlags.NoTruncation |
  ts.TypeFormatFlags.InTypeAlias |
  ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope;

/** The list as it should stand on disk. */
export function pageComponents() {
  const { config } = ts.readConfigFile(join(PKG, "tsconfig.json"), ts.sys.readFile);
  const { options } = ts.parseJsonConfigFileContent(config, ts.sys, PKG);
  const program = ts.createProgram([join(PKG, "src/index.ts")], { ...options, noEmit: true });
  const checker = program.getTypeChecker();
  const real = (symbol) =>
    symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
  const index = checker.getSymbolAtLocation(program.getSourceFile(join(PKG, "src/index.ts")));
  const exported = new Map(
    checker.getExportsOfModule(index).map((symbol) => [symbol.name, real(symbol)]),
  );
  const own = (node) => node?.getSourceFile().fileName.split("/").join(sep).startsWith(SRC);

  /** The package's own types the lines name: each is explained once, at the end. */
  const named = new Map();
  /** A type in full; the strings of a union in alphabetical order, as the checker's own varies. */
  const values = (type) => {
    const parts = type.isUnion() ? type.types : [type];
    return parts
      .map((part) => checker.typeToString(part, undefined, FULL))
      .sort()
      .join(" | ");
  };
  /** A type as its source writes it, a `typeof` of a constant as the values it stands for. */
  const write = (node) => {
    let computed = false;
    const visit = (child) => {
      if (ts.isTypeQueryNode(child)) computed = true;
      if (ts.isTypeReferenceNode(child)) {
        const symbol = checker.getSymbolAtLocation(child.typeName);
        const type = symbol && real(symbol);
        const kinds = ts.SymbolFlags.TypeAlias | ts.SymbolFlags.Interface;
        if (type && type.flags & kinds && own(type.declarations?.[0]))
          named.set(type.name, { symbol: type, uses: (named.get(type.name)?.uses ?? 0) + 1 });
      }
      ts.forEachChild(child, visit);
    };
    visit(node);
    const text = computed
      ? values(checker.getTypeFromTypeNode(node))
      : printer.printNode(ts.EmitHint.Unspecified, node, node.getSourceFile());
    return text
      .replace(/\s+/g, " ")
      .replace(/; }/g, " }")
      .replace(/\b(?:React|JSX)\.(?=[A-Z])/g, "");
  };
  /** The members of a props type: the package's own written out, an element's named as a whole. */
  const members = (type) => {
    const lines = new Map();
    let element = false;
    for (const part of type.isUnion() ? type.types : [type]) {
      for (const prop of checker.getPropertiesOfType(part)) {
        const node = prop.valueDeclaration ?? prop.declarations?.[0];
        if (!own(node)) element = true;
        else if (prop.name === "className") lines.set("className", "className?");
        else if (node.type && !lines.has(prop.name)) {
          const name = /^[\w$]+$/.test(prop.name) ? prop.name : JSON.stringify(prop.name);
          const optional = prop.flags & ts.SymbolFlags.Optional ? "?" : "";
          lines.set(prop.name, `${name}${optional}: ${write(node.type)}`);
        }
      }
    }
    return [...lines.values(), ...(element ? ["…attributes"] : [])];
  };
  /** What it is: the first sentence over it, else over the file named after it, its asides cut. */
  const says = (symbol) => {
    let text = ts.displayPartsToString(symbol.getDocumentationComment(checker));
    const file = symbol.valueDeclaration.getSourceFile();
    const kebab = symbol.name.replace(/(?<=[a-z])(?=[A-Z])/g, "-").toLowerCase();
    if (!text && basename(file.fileName, ".tsx") === kebab)
      text = /^\/\*\*([^]*?)\*\//.exec(file.text)?.[1].replace(/^ *\* ?/gm, "") ?? "";
    const flat = text
      .replace(/\{@link (\w+)\}/g, "$1")
      .replace(/\s+/g, " ")
      .trim();
    const sentence = (/^.*?\.(?= |$)/.exec(flat)?.[0] ?? flat).replace(/\.$/, "");
    const short =
      sentence.length > 110 ? sentence.replace(/(?<=.{40}?)(?: —|;| \().*$/, "") : sentence;
    return short && `${short}.`;
  };

  const missing = [];
  const groups = Object.entries(GROUPS).map(([title, names]) => {
    const lines = names.flatMap((name) => {
      const symbol = exported.get(name);
      if (symbol === undefined) return (missing.push(name), []);
      const node = symbol.valueDeclaration;
      const type = checker.getTypeOfSymbolAtLocation(symbol, node);
      const signature = type.getCallSignatures()[0];
      if (!/^[A-Z]/.test(name)) {
        const params = signature.declaration.parameters.map(
          (p) => `${p.name.getText()}${p.questionToken ? "?" : ""}: ${write(p.type)}`,
        );
        const result = signature.declaration.type;
        const returns = result ? write(result) : checker.typeToString(signature.getReturnType());
        return [`- \`${name}(${params.join(", ")}): ${returns}\` ${says(symbol)}`.trim()];
      }
      const props = signature.parameters[0];
      const list = props ? members(checker.getTypeOfSymbolAtLocation(props, node)) : [];
      return [
        `- **${name}**${list.length ? ` \`${list.join("; ")}\`` : ""} ${says(symbol)}`.trim(),
      ];
    });
    return [`## ${title}`, "", ...lines, ""];
  });
  if (missing.length > 0)
    throw new Error(`Not exported any more, take them out of GROUPS: ${missing.join(", ")}`);

  const icons = checker
    .getPropertiesOfType(checker.getTypeOfSymbol(exported.get("ICONS")))
    .map((icon) => icon.name)
    .sort();

  const types = new Map();
  for (const [name, { symbol }] of named) {
    if (UNEXPLAINED.has(name)) continue;
    const node = symbol.declarations[0];
    const type = checker.getDeclaredTypeOfSymbol(symbol);
    const shape = ts.isInterfaceDeclaration(node) || ts.isTypeLiteralNode(node.type);
    types.set(name, shape ? `{ ${members(type).join("; ")} }` : write(node.type));
  }
  let list = [
    ...groups.flat(),
    "## Types named above",
    "",
    ...[...types]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, text]) => `- ${name}: \`${text}\``),
  ].join("\n");
  // A short union of strings named once is told in its place.
  for (const [name, text] of types) {
    if (named.get(name).uses > 1 || !/^[\w" |-]{1,70}$/.test(text) || !/["\d]/.test(text)) continue;
    list = list.replace(`\n- ${name}: \`${text}\``, "").replace(new RegExp(`\\b${name}\\b`), text);
  }

  const table = exported.get("TOKEN_GROUPS").valueDeclaration.getText();
  const variables = Object.entries(TOKENS).map(([title, [id, only]]) => {
    const group = table.split(/^ {4}id: /m).find((text) => text.startsWith(`"${id}"`));
    const names = [...group.matchAll(/"(--ui-[\w-]+)"/g)].map(([, name]) => name);
    const folded = names
      .filter((n) => only.test(n))
      .map((n) => n.replace(/(?<=-tone-)[a-z]+/, "<tone>"));
    return `- ${title}: ${[...new Set(folded)].map((n) => `\`${n}\``).join(", ")}`;
  });
  return `${INTRO}
${list}

## Icons

\`<GlyphIcon d={ICONS.search} size={16} />\`, in the ink of the text around it. The names:
${icons.join(", ")}.

## Variables for your own stylesheet

Every theme sets them, so a page that reads them follows light, dark and the user's theme.

${variables.join("\n")}
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(TARGET, pageComponents());
