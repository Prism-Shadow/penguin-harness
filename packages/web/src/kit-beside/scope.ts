/**
 * Keeps the kit's stylesheet to the kit while the app still has screens on penguin-ui.
 *
 * Both libraries give a meaning to the same names: the kit's `text-sm`, `accent` and `--radius-md`
 * are not penguin-ui's. So the kit is compiled in a sheet of its own (sheet.css), and this step
 * rewrites every selector of it, so that it matches only inside a kit root:
 *
 * - `.style-penguin`, which a page on the kit puts on its outermost element;
 * - `[data-base-ui-portal]`, the box Base UI puts round every dialog, menu and tooltip in the body.
 *   penguin-ui has no Base UI, so an old screen never has one.
 * - `.pk-drag-layer`, the picture of what one drags, which the kit's `useDrag` puts in the body.
 *
 * What the kit declares on `:root` it declares on the outermost kit root instead. The kit's files
 * know nothing of this. The folder goes with the last screen on penguin-ui: the kit's sheet then
 * joins styles.css.
 */

import type { Container, Plugin, Rule } from "postcss";

export const KIT_ROOTS = [".style-penguin", "[data-base-ui-portal]", ".pk-drag-layer"];
const KIT_ROOT = `:is(${KIT_ROOTS.join(", ")})`;
const INSIDE = `:where(${KIT_ROOT}, ${KIT_ROOT} *)`;
/** Written out root by root: a rule whose last part is only a list is tried on every element of the page. */
const EVERYTHING = KIT_ROOTS.flatMap((root) => [`:where(${root})`, `:where(${root}) *`]);
const OUTERMOST = KIT_ROOTS.map((root) => `:where(${root}:not(${KIT_ROOT} *))`);

/** Splits at `separator` outside brackets. */
function split(text: string, separator: "," | "::"): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === "\\") i++;
    else if (char === "(" || char === "[") depth++;
    else if (char === ")" || char === "]") depth--;
    else if (depth === 0 && text.startsWith(separator, i)) {
      parts.push(text.slice(start, i).trim());
      start = i + separator.length;
      i = start - 1;
    }
  }
  return [...parts, text.slice(start).trim()];
}

const isRoot = (selector: string) =>
  /^(:root|:host|html|body|\.dark)(?![\w-])[^\s>+~]*$/.test(selector);

/** A build writes `:before` for `::before`, and nothing may stand after a pseudo-element. */
const OLD_PSEUDO = /(?<![\\:]):(?=(?:before|after|first-line|first-letter)(?![\w-]))/g;

/** `.pk-card::before > a` → `.pk-card` with `also`, then the rest. */
function onFirst(selector: string, also: string): string {
  let depth = 0;
  for (let i = 0; i < selector.length; i++) {
    const char = selector[i]!;
    if (char === "\\") i++;
    else if (char === "(" || char === "[") depth++;
    else if (char === ")" || char === "]") depth--;
    else if (depth === 0 && (/[\s>+~]/.test(char) || selector.startsWith("::", i)))
      return selector.slice(0, i) + also + selector.slice(i);
  }
  return selector + also;
}

/**
 * A recipe is `.style-penguin .pk-card`. The root itself may be such a part (a page whose outermost
 * element is a `PageFrame`), so the recipe is for the root and for what is in it.
 */
const RECIPE = /^\.style-penguin\s+(?=[.[:])/;

export function scopeSelector(selector: string): string {
  return split(selector.replace(OLD_PSEUDO, "::"), ",")
    .filter((one) => one !== ":host")
    .flatMap((one) => {
      if (one === ".style-penguin") return KIT_ROOTS;
      if (RECIPE.test(one))
        return onFirst(one.replace(RECIPE, ""), `:is(${KIT_ROOT}, ${KIT_ROOT} *)`);
      if (one.includes(".style-penguin")) return one.replaceAll(".style-penguin", KIT_ROOT);
      if (isRoot(one)) {
        const roots = OUTERMOST.map((root) => `${one} ${root}`);
        // A dark box in a light kit root, such as the terminal's, has the dark colours too.
        return one === ".dark" ? [...roots, `:where(${KIT_ROOT}) ${one}`] : roots;
      }
      const [element, ...pseudo] = split(one, "::");
      const inside = element === "*" ? EVERYTHING : [`${element}${INSIDE}`];
      return inside.map((part) => [part, ...pseudo].join("::"));
    })
    .join(", ");
}

/** The kit's scripts read its springs off the document's root. */
const READ_BY_SCRIPTS = /^--(duration|ease)-spring-/;
/** The theme's own tokens stay the root's, where the packs set them. */
const OF_THE_THEME = /^--(ui|layer)-/;

/**
 * Left out until the kit's sheet is the app's own: bound to an ancestor, `::selection` and
 * `::highlight()` have the browser restyle the whole page whenever a dialog opens, and a `:has()` on
 * the root looks at every portal. The app's sheet colours a selection, and no screen here searches.
 */
const LEFT_OUT = /::(selection|highlight)|^:root\S*:has\(/;

/** Moves a rule on the document's root to the outermost kit root. */
function moveFromRoot(rule: Rule): void {
  const moved = rule.cloneAfter({ selector: scopeSelector(rule.selector) });
  moved.walkDecls((line) => void (OF_THE_THEME.test(line.prop) && line.remove()));
  let kept = 0;
  rule.walkDecls((line) => void (READ_BY_SCRIPTS.test(line.prop) ? kept++ : line.remove()));
  if (kept === 0) rule.remove();
}

/** The same for the recipes that stand inside `.style-penguin { … }`. */
function scopeNested(container: Container): void {
  for (const child of container.nodes ?? []) {
    if (child.type === "atrule" && !/keyframes$/.test(child.name)) scopeNested(child);
    else if (child.type === "rule")
      child.selector = split(child.selector, ",")
        .map((one) =>
          /^[.[:]/.test(one) && !one.includes("&") ? onFirst(one, ":is(&, & *)") : one,
        )
        .join(", ");
  }
}

function scope(container: Container): void {
  for (const child of [...(container.nodes ?? [])]) {
    if (child.type === "rule") {
      if (LEFT_OUT.test(child.selector)) child.remove();
      else if (split(child.selector, ",").some(isRoot)) moveFromRoot(child);
      else {
        if (child.selector === ".style-penguin") scopeNested(child);
        child.selector = scopeSelector(child.selector);
      }
    } else if (child.type === "atrule") {
      // Tailwind's defaults for engines without @property: the app's sheet has the same.
      if (child.name === "layer" && child.params === "properties") child.remove();
      else if (!/keyframes$|^property$|^font-face$/.test(child.name)) scope(child);
    }
  }
}

/** The PostCSS step; every other sheet passes unchanged. */
export const scopeKitSheet: Plugin = {
  postcssPlugin: "scope-kit-sheet",
  Once(root) {
    if (root.source?.input.file?.endsWith("kit-beside/sheet.css")) scope(root);
  },
};

/** A selector for the document's root by its theme, accent or mode alone. */
const THEME_OF_ROOT = /^:root(\[data-(theme|theme-base|accent)\b[^\]]*\]|\.dark|:not\([^)]*\))*$/;

/**
 * The themes' values for an element that wears a theme of its own (`data-theme-scope`): a picture of
 * a theme on Settings › Appearance. penguin-ui's packs set them on the root alone.
 */
export const themeInPictures: Plugin = {
  postcssPlugin: "theme-in-pictures",
  Once(root) {
    root.walkRules((rule) => {
      if (!split(rule.selector, ",").every((one) => THEME_OF_ROOT.test(one))) return;
      if (!rule.some((line) => line.type === "decl" && line.prop.startsWith("--ui-"))) return;
      rule.selector = rule.selector.replaceAll(":root", ":is(:root, [data-theme-scope])");
    });
  },
};
