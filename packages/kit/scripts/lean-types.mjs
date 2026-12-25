/**
 * A declaration file without what says nothing to a reader: the names a component takes out of its
 * props (`{ className, ...props }: Props` is written `props: Props`, the names stand in the type), a
 * type's default arguments, three of each four spaces of indentation. The types are the same.
 *
 * Used for the one file an Agent reads while it writes a page (build-workbench.mjs), and for those
 * that our own packages are checked against (packages/web/scripts/gen-kit-types.mjs).
 */

/** The defaults of React's ReactElement, which TypeScript spells out, with or without a prefix. */
const DEFAULT_ELEMENT =
  /\bReactElement<unknown, string \| (?:[\w$]+\.|import\("react"\)\.)*JSXElementConstructor<any>>/g;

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
  let out = text;
  for (const [start, end, name] of cuts.reverse())
    out = out.slice(0, start) + name + out.slice(end);
  return out
    .replace(DEFAULT_ELEMENT, "ReactElement")
    .replace(/^(?: {4})+/gm, (spaces) => "\t".repeat(spaces.length / 4));
}
