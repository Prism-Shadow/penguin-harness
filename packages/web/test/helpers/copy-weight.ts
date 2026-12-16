/**
 * How the copy-length guards weigh a piece of user-facing text: the dictionaries'
 * (copy-length.test.ts) and the built-in plugins' descriptions (plugin-description-length.test.ts)
 * share one cap and one way of counting, so a paragraph lands on the same side of the line
 * wherever it is written.
 */
import ts from "typescript";

/** The most a piece of text may weigh, in English characters. */
export const CAP = 300;

/**
 * What one CJK character (or full-width punctuation mark) weighs against an English one: about
 * the ratio between an English entry and its Chinese counterpart in the dictionaries.
 */
export const CJK_WEIGHT = 2.5;

const CJK = /[　-〿㐀-鿿豈-﫿＀-￯]/u;

/** The weight of a text: one per character, {@link CJK_WEIGHT} per CJK character. */
export function weigh(text: string): number {
  let weight = 0;
  for (const ch of text) weight += CJK.test(ch) ? CJK_WEIGHT : 1;
  return weight;
}

/**
 * The text of a string-valued expression, with each interpolation as "{x}" (three characters,
 * a short word), or `undefined` when the expression is not a string.
 */
export function textOf(node: ts.Expression): string | undefined {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isTemplateExpression(node)) {
    return node.templateSpans.reduce((s, span) => `${s}{x}${span.literal.text}`, node.head.text);
  }
  if (ts.isTaggedTemplateExpression(node)) return textOf(node.template);
  if (ts.isParenthesizedExpression(node)) return textOf(node.expression);
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = textOf(node.left);
    const right = textOf(node.right);
    if (left !== undefined || right !== undefined) return `${left ?? "{x}"}${right ?? "{x}"}`;
  }
  return undefined;
}
