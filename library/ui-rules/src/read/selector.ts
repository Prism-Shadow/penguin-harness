/** Selectors, as far as the rules ask: what they style, how much they weigh, what they are nested in. */
import { splitTop, writtenOut, type CssRule } from "./css.js";

/** Tag, classes, ids and attributes of what a selector styles: `button`, `.primary`, `[disabled]`. */
export function marksOf(selector: string): string[] {
  const last =
    splitTop(selector, " ")
      .at(-1)
      ?.text.replace(/^[>+~]/, "") ?? "";
  const parts = last
    .replace(/:(?:where|is)\(([^()\s,>+~]*)\)/g, "$1")
    .match(/::?[\w-]+(?:\((?:[^()]|\([^()]*\))*\))?|[.#][\w-]+|\[[^\]]*\]|[a-zA-Z][\w-]*/g);
  return (parts ?? []).filter((part) => !part.startsWith(":"));
}

/** A rule's selectors with the rules they are nested in written out. */
export function fullSelectors(rule: CssRule): string[] {
  let outer = [""];
  for (const parent of [...rule.parents, null]) {
    const own =
      parent === null ? rule.selectors : splitTop(parent, ",").flatMap((p) => writtenOut(p.text));
    outer = outer.flatMap((above) =>
      own.map((s) =>
        above === "" ? s : s.includes("&") ? s.replaceAll("&", above) : `${above} ${s}`,
      ),
    );
    // `& + &` doubles the text with every level: longer than this, nobody means it.
    if (rule.parents.length > 0) outer = outer.filter((s) => s.length < 400);
    outer = outer.slice(0, 24);
  }
  return outer;
}
