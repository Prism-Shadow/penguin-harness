/**
 * What a page that draws with the component kit loads of it.
 *
 * A page writes `import { Card, PlusIcon } from …` as in any program, and a bundler would leave out
 * what it doesn't name. Here none runs, and the kit's and lucide's whole modules are megabytes. So
 * the emitted import is pointed at the smaller file that has the name (`parts` of the runtime's
 * manifest), and the icons are written into one module beside the pages, with the drawings they
 * name and no others. An import the server can't take apart (`import * as Icons`, a name it doesn't
 * know) keeps the whole module, which shares its code with the parts.
 */
import path from "node:path";
import type { Expression, ImportDeclaration, ImportSpecifier, Statement } from "typescript";
import type { UiRuntime } from "./ui-runtime.js";

type TypeScript = typeof import("typescript");

/** The module with the icons of the pages, beside them. */
export const PAGE_ICONS_FILE = "__page__.icons.js";

const KIT = "@prismshadow/penguin-kit";
const LUCIDE = "lucide-react";
/** Before a file of the runtime, its name in the page's import map ({@link partSpecifiers}). */
const RUNTIME = "penguin-runtime/";

/** The import map's entries for the files {@link pageImports} points at. */
export function partSpecifiers(kit: { parts: Record<string, string>; icons: string }) {
  const files = new Set([...Object.values(kit.parts), kit.icons]);
  return Object.fromEntries([...files].map((file) => [RUNTIME + file, file]));
}

export function pageImports(ts: TypeScript, runtime: UiRuntime) {
  const { imports, parts, icons: makeIcon } = runtime.manifest.kit!;
  const { names, drawings } = JSON.parse(runtime.classSource("icons.json")) as {
    names: Record<string, string>;
    drawings: Record<string, unknown>;
  };
  const used = new Set<string>();
  const files = new Set<string>();
  const f = ts.factory;

  const nameOf = (one: ImportSpecifier) => (one.propertyName ?? one.name).text;

  function apart(node: ImportDeclaration, icons: string): Statement[] | ImportDeclaration {
    const from = (node.moduleSpecifier as Expression & { text?: string }).text;
    const clause = node.importClause;
    const named = clause?.namedBindings;
    const whole = () => {
      if (from !== undefined && Object.hasOwn(imports, from)) files.add(imports[from]!);
      return node;
    };
    if ((from !== KIT && from !== LUCIDE) || clause?.name !== undefined) return whole();
    if (named === undefined || !ts.isNamedImports(named)) return whole();
    const byFile = new Map<string, ImportSpecifier[]>();
    for (const one of named.elements) {
      const name = nameOf(one);
      let file = from;
      if (from === KIT && Object.hasOwn(parts, name)) {
        file = RUNTIME + parts[name];
        files.add(parts[name]!);
      } else if (from === LUCIDE && Object.hasOwn(names, name)) {
        file = icons;
        used.add(name);
        files.add(makeIcon);
      } else files.add(imports[from]!);
      byFile.set(file, [...(byFile.get(file) ?? []), one]);
    }
    return [...byFile].map(([file, names]) =>
      f.createImportDeclaration(
        undefined,
        f.createImportClause(false, undefined, f.createNamedImports(names)),
        f.createStringLiteral(file),
      ),
    );
  }

  return {
    /** Runs after the compiler has dropped the imports that are only types. */
    transformer:
      (uiDir: string): import("typescript").TransformerFactory<import("typescript").SourceFile> =>
      () =>
      (source) => {
        const depth = path.relative(uiDir, path.dirname(source.fileName)).split(path.sep);
        const up = depth[0] === "" ? "./" : "../".repeat(depth.length);
        const statements = source.statements.flatMap((statement) =>
          ts.isImportDeclaration(statement) ? apart(statement, up + PAGE_ICONS_FILE) : statement,
        );
        return f.updateSourceFile(source, statements);
      },
    /** The runtime's files the emitted pages import, once every page is emitted. */
    files: () => [...files].sort(),
    /** The text of {@link PAGE_ICONS_FILE}, once every page is emitted. */
    icons: () =>
      [
        `import { createLucideIcon } from ${JSON.stringify(RUNTIME + makeIcon)};`,
        ...[...used]
          .sort()
          .map(
            (name) =>
              `export const ${name} = createLucideIcon(${JSON.stringify(drawings[names[name]!])});`,
          ),
        "",
      ].join("\n"),
  };
}
