/** What paints the whole page: a stylesheet rule, an element's own style or its classes. */
import type { ClassToken } from "../read/classes.js";
import type { CssRule } from "../read/css.js";
import { attribute, type Element } from "../read/markup.js";
import { componentAt, type ClassGroup, type Declaration } from "../read/source.js";
import type { Surface } from "../types.js";

/** The page itself, or the one box it is drawn in. */
const ROOT = /^(html|body|:root|#root|#app|\.app)$/;
const SHELL =
  /^[.#](app|shell|page|layout|root|wrap(per)?|main|screen)(-(shell|root|wrap(per)?))?$/;

const says = (rule: CssRule, property: RegExp, value: RegExp) =>
  rule.declarations.some((d) => property.test(d.property) && value.test(d.value));

/** The selector by which a rule covers the whole page, or null. */
export function wholePage(rule: CssRule): string | null {
  if (rule.atRules.some((a) => /^@media print\b/.test(a))) return null;
  const over = says(rule, /^position$/, /fixed|absolute/);
  const height = /^(min-)?(height|block-size)$/;
  const tall = says(rule, height, /^100[ds]?vh$/);
  const full = says(rule, height, /^100%$/);
  for (const selector of rule.selectors) {
    const bare = selector.replace(/(\[[^\]]*\]|\.(dark|light)|:not\([^)]*\))+$/, "");
    if (ROOT.test(bare) || /^(:root|html)\S*\s+body$/.test(selector)) return selector;
    // `body::before { position: fixed; inset: 0 }`: a sheet over the page, under its content.
    if (/^(html|body)::?(before|after)$/.test(bare) && over) return selector;
    if (over) continue;
    if (full && SHELL.test(bare)) return selector;
    if (tall && !rule.selectors.some((s) => /side|nav|rail|drawer|modal|dialog/i.test(s)))
      return selector;
  }
  return null;
}

/** Whether a style makes its element as tall as the window, in the page's own flow. */
export const fullHeight = (block: readonly Declaration[]): boolean =>
  block.some(
    (d) => /^(min-)?(height|block-size)$/.test(d.property) && /^100[ds]?vh$/.test(d.value),
  ) && !block.some((d) => d.property === "position" && /fixed|absolute/.test(d.value));

/** The first real element a component returns: only context providers and fragments around it. */
function outermost(element: Element | null): boolean {
  for (let up = element?.parent; up !== null; up = up.parent)
    if (
      up === undefined ||
      !/^$|Provider$|Context$|^(React\.)?(Fragment|Suspense|StrictMode)$/.test(up.tag)
    )
      return false;
  return true;
}

/** The class that paints a full-height box, or null. */
export function pagePaint({ classes, element }: ClassGroup, surface: Surface): ClassToken | null {
  const paint = classes.find(
    (c) =>
      c.variants.length === 0 &&
      (/^bg-(background|canvas|surface|white|black|card|muted)$/.test(c.utility) ||
        /^bg-[a-z]+-\d{2,3}$/.test(c.utility)),
  );
  if (paint === undefined) return null;
  const has = (pattern: RegExp) =>
    classes.some((c) => c.variants.length === 0 && pattern.test(c.utility));
  const window = has(/^(min-)?h-(screen|dvh|svh|\[100[ds]?vh\])$/);
  const whole =
    surface === "product" &&
    has(/^(min-)?h-full$/) &&
    (has(/^w-full$/) || outermost(element)) &&
    !has(/^(absolute|fixed)$/);
  if (!window && !whole) return null;
  // A frame's fill is the paper of the document inside it, unless the frame is the whole page.
  if (element?.tag === "iframe" && !window) return null;
  if (
    element !== null &&
    (element.spread ||
      element.tag === "WallpaperSurface" ||
      attribute(element, "data-wallpaper-surface") !== undefined)
  )
    return null;
  return paint;
}
