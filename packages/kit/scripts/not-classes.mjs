/**
 * Words the kit's code uses for something else and Tailwind reads as utilities: a prop's value
 * (`variant="outline"`), a slot (`data-slot="table-row"`), an event (`"resize"`), a variable
 * (`if (!container)`). No kit element has one of them as a class, so their rules would ship for
 * nobody; `container` alone brings six media queries. An app that uses one gets it from its own scan.
 *
 * `classWordsUsed` keeps the list honest: the build stops when a component starts to use one.
 */
import ts from "typescript";

export const NOT_CLASSES = new Set([
  "!container",
  "blur",
  "container",
  "ease-out",
  "outline",
  "paused",
  "resize",
  "running",
  "static",
  "table",
  "table-caption",
  "table-cell",
  "table-row",
  "transform",
  "transition",
  "visible",
]);

/**
 * The words of the list that stand in a `className`, or in a string handed to cn, cva, part or
 * slotted. A constant of the same file counts where it is used as one: `const ROW = "table w-full"`,
 * or a table of sizes a prop looks up.
 */
export function classWordsUsed(file, text) {
  const used = new Set();
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const constants = new Map();
  const collect = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer)
      constants.set(node.name.text, [...(constants.get(node.name.text) ?? []), node.initializer]);
    ts.forEachChild(node, collect);
  };
  const visit = (node, inClass) => {
    if (inClass && ts.isIdentifier(node) && constants.has(node.text)) {
      const values = constants.get(node.text);
      constants.delete(node.text);
      for (const value of values) visit(value, true);
    }
    if (
      inClass &&
      (ts.isStringLiteralLike(node) ||
        ts.isTemplateHead(node) ||
        ts.isTemplateMiddleOrTemplateTail(node))
    ) {
      for (const word of node.text.split(/\s+/)) if (NOT_CLASSES.has(word)) used.add(word);
    }
    ts.forEachChild(node, (child) => visit(child, holdsClasses(node, child, inClass)));
  };
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  collect(source);
  visit(source, false);
  return [...used].sort();
}

function holdsClasses(node, child, inClass) {
  if (ts.isJsxAttribute(node))
    return child === node.initializer && /class/i.test(node.name.getText());
  if (ts.isCallExpression(node))
    return child !== node.expression && /^(cn|clsx|cva|part|slotted|twMerge)$/.test(node.expression.getText());
  // `cn(variant === "outline" && "border")`: what is compared is not a class.
  if (ts.isBinaryExpression(node) && /^[=!]==?$/.test(node.operatorToken.getText())) return false;
  // `defaultVariants: { variant: "outline" }` names a variant.
  if (ts.isPropertyAssignment(node) && node.name.getText() === "defaultVariants") return false;
  // `mergeProps({ className: "table" })`
  if (ts.isPropertyAssignment(node) && /^(class|className)$/.test(node.name.getText()))
    return child === node.initializer;
  return inClass;
}
