/**
 * The source of a .ts/.tsx file with every comment (JSDoc and JSX comments too) removed, for the
 * kit's utility scan (build-css.mjs): a class named in prose is not one the kit renders. Printed
 * by TypeScript, so strings, template literals and JSX text keep their exact text.
 */
import ts from "typescript";

const printer = ts.createPrinter({ removeComments: true });

export function withoutComments(file, text) {
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return printer.printFile(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, kind));
}
