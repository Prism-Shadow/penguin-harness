/**
 * A declaration file without what says nothing to a reader: the names a component takes out of its
 * props (`{ className, ...props }: Props` is written `props: Props`, the names stand in the type), a
 * type's default arguments, three of each four spaces of indentation, the two lines of a comment that
 * hold only its signs, and the list of exports at the end where `export` can stand at the declaration.
 * The types and the words are the same.
 *
 * Used for the one file an Agent reads while it writes a page (build-workbench.mjs), and for those
 * that our own packages are checked against (packages/web/scripts/gen-kit-types.mjs).
 */

/** The defaults of React's ReactElement, which TypeScript spells out, with or without a prefix. */
const DEFAULT_ELEMENT =
  /\bReactElement<unknown, string \| (?:[\w$]+\.|import\("react"\)\.)*JSXElementConstructor<any>>/g;

/** The file's own names, moved from `export { A, type B }` to where they are declared, as [from, to, text]. */
function exportsAtTheirDeclarations(ts, source) {
  const declared = new Map();
  for (const statement of source.statements) {
    const names = ts.isVariableStatement(statement)
      ? statement.declarationList.declarations.map(({ name }) => name.getText(source))
      : [statement.name?.getText(source)];
    // One of several names in one statement can't be exported alone.
    for (const name of names)
      declared.set(name, [...(declared.get(name) ?? []), names.length === 1 ? statement : null]);
  }
  const cuts = [];
  const exported = new Set();
  const lists = [];
  for (const statement of source.statements) {
    if (!ts.isExportDeclaration(statement) || statement.moduleSpecifier || !statement.exportClause)
      continue;
    const stays = [];
    for (const element of statement.exportClause.elements) {
      const at = element.propertyName ? undefined : declared.get(element.name.text);
      const typeOnly = element.isTypeOnly || statement.isTypeOnly;
      const moves = at?.every(
        (d) =>
          d !== null &&
          (!typeOnly || ts.isInterfaceDeclaration(d) || ts.isTypeAliasDeclaration(d)),
      );
      if (moves)
        for (const d of at) {
          exported.add(d);
          cuts.push([d.getStart(source), d.getStart(source), "export "]);
        }
      else stays.push(element.getText(source));
    }
    lists.push(statement);
    const type = statement.isTypeOnly ? "type " : "";
    const words = stays.length > 0 ? `export ${type}{ ${stays.join(", ")} };` : "";
    cuts.push([statement.getStart(source), statement.end, words]);
  }
  // Without any list, a declaration file exports all it declares, and one without imports and exports
  // is no module: an empty list keeps both as they were.
  const inner = source.statements.some(
    (s) => !exported.has(s) && !ts.isImportDeclaration(s) && !lists.includes(s),
  );
  const none = cuts.every(([, , words]) => !/^export (?:type )?\{/.test(words));
  if (lists.length > 0 && none && (inner || exported.size === 0)) cuts.at(-1)[2] = "export {};";
  return cuts;
}

export function leanTypes(ts, text) {
  const source = ts.createSourceFile("index.d.ts", text, ts.ScriptTarget.Latest, true);
  const cuts = [];
  const visit = (node) => {
    if (ts.isParameter(node) && !ts.isIdentifier(node.name)) {
      const taken = node.parent.parameters.map((other) => other.name.getText(source));
      let name = "props";
      while (taken.includes(name)) name += "_";
      cuts.push([node.name.getStart(source), node.name.end, name]);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  cuts.push(...exportsAtTheirDeclarations(ts, source));
  cuts.sort((a, b) => a[0] - b[0]);
  let out = text;
  for (const [start, end, name] of cuts.reverse())
    out = out.slice(0, start) + name + out.slice(end);
  return out
    .replace(DEFAULT_ELEMENT, "ReactElement")
    .replace(/\/\*\*\n\s*\* (?=\S)/g, "/** ")
    .replace(/(?<=\S)\n\s*\*\//g, " */")
    .replace(/^(?: {4})+/gm, (spaces) => "\t".repeat(spaces.length / 4));
}
