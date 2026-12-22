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
  "shrink",
  "static",
  "table",
  "table-caption",
  "table-cell",
  "table-row",
  "transform",
  "transition",
  "visible",
]);

/** The words of the list that stand in a `className`, or in a string handed to cn, cva or part. */
export function classWordsUsed(file, text) {
  const used = new Set();
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const visit = (node, inClass) => {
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
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind), false);
  return [...used].sort();
}

function holdsClasses(node, child, inClass) {
  if (ts.isJsxAttribute(node))
    return child === node.initializer && /class/i.test(node.name.getText());
  if (ts.isCallExpression(node))
    return child !== node.expression && /^(cn|clsx|cva|part)$/.test(node.expression.getText());
  // `cn(variant === "outline" && "border")`: what is compared is not a class.
  if (ts.isBinaryExpression(node) && /^[=!]==?$/.test(node.operatorToken.getText())) return false;
  // `defaultVariants: { variant: "outline" }` names a variant.
  if (ts.isPropertyAssignment(node) && node.name.getText() === "defaultVariants") return false;
  return inClass;
}
