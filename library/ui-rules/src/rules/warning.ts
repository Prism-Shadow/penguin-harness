/** The warning colour: a mark's own, too pale for words. */
import type { Element } from "../read/markup.js";
import type { Source } from "../read/source.js";
import type { Rule } from "../types.js";

/** What a child in braces shows as words: not an element, a comment, or something named as a mark. */
const NO_WORDS = /^\s*$|<|^\s*\/[*/]|icon|mark|glyph|^\s*children\s*$/i;

const INK =
  /^text-(foreground|muted-foreground|card-foreground|destructive|success|info|primary|inherit)\b/;

/** Whether an element shows words in the ink it is given: its own, or those of a part that takes no ink of its own. */
function words(source: Source, element: Element): boolean {
  return element.children.some((child) => {
    if (child.kind === "text") return child.text.trim() !== "";
    if (child.kind === "code")
      return !NO_WORDS.test(source.text.slice(child.range.at, child.range.end));
    const inked = source.classes.some(
      (group) => group.element === child.element && group.classes.some((c) => INK.test(c.utility)),
    );
    return !inked && words(source, child.element);
  });
}

const WARNING = /^text-warning(-mark)?$/;

export const warningWords: Rule = {
  id: "warning-words",
  level: "problem",
  weight: 62,
  surfaces: ["product"],
  says: "words in the warning colour",
  why: "On white it is as pale as 1.7:1 and cannot be read; beside quiet words the icon only repeats them.",
  how: "`text-warning` or `text-warning-mark` on an element that shows words.",
  instead: {
    product:
      "`text-muted-foreground` on the words, and `text-warning-mark` only on the icon before them (`TriangleAlertIcon` from `lucide-react`)",
  },
  bad: {
    surface: "product",
    path: "row.tsx",
    text: 'export const Failed = ({ error }: Props) => <p className="text-warning">{error}</p>;\n',
  },
  good: {
    surface: "product",
    path: "row.tsx",
    text: 'export const Failed = ({ error }: Props) => <p className="text-muted-foreground"><TriangleAlertIcon className="text-warning-mark" />{error}</p>;\n',
  },
  *find(source) {
    for (const { classes, element } of source.classes) {
      const c = classes.find((x) => WARNING.test(x.utility));
      if (c === undefined || element === null) continue;
      if (words(source, element)) yield { at: c.at, found: c.utility };
    }
  },
};

export const warningIcon: Rule = {
  id: "warning-icon",
  level: "problem",
  weight: 61,
  surfaces: ["product"],
  says: "an icon in the bare warning colour",
  why: "A theme's `warning` is a fill made to carry dark text: on a light page an icon in it is as pale as 1.7:1.",
  how: "`text-warning` on anything that shows no words, or in a table of classes.",
  instead: { product: "`text-warning-mark`: 3:1 and more on every ground of every theme" },
  bad: {
    surface: "product",
    path: "row.tsx",
    text: 'export const Waits = () => <HourglassIcon className="text-warning" />;\n',
  },
  good: {
    surface: "product",
    path: "row.tsx",
    text: 'export const Waits = () => <HourglassIcon className="text-warning-mark" />;\n',
  },
  *find(source) {
    for (const { classes, element } of source.classes)
      for (const c of classes)
        if (c.utility === "text-warning" && (element === null || !words(source, element)))
          yield { at: c.at, found: "text-warning" };
  },
};
