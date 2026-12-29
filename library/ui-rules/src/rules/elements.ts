/** The elements a page is written with, found by the tag, class or id a selector names. */
import { attribute, type Attribute, type Element } from "../read/markup.js";
import { marksOf } from "../read/selector.js";
import type { Source } from "../read/source.js";
import type { ScanContext } from "../types.js";

/** Elements that are a target already, or that a click on is expected to reach. */
export const INTERACTIVE = new Set(
  "a button input select textarea option label summary details dialog form audio video iframe embed object area html body".split(
    " ",
  ),
);

export const literal = (a: Attribute | undefined) =>
  typeof a?.value === "string" ? a.value : undefined;

const indexes = new WeakMap<ScanContext, Map<string, Element[]>>();
const homes = new WeakMap<Element, Source>();

function index(context: ScanContext): Map<string, Element[]> {
  let all = indexes.get(context);
  if (all !== undefined) return all;
  indexes.set(context, (all = new Map()));
  for (const source of context.sources)
    for (const element of source.elements) {
      homes.set(element, source);
      const id = literal(attribute(element, "id"));
      for (const mark of [
        element.tag,
        ...(literal(attribute(element, "class"))?.match(/\S+/g) ?? []).map((c) => `.${c}`),
        ...(id === undefined ? [] : [`#${id}`]),
      ]) {
        const list = all.get(mark);
        if (list === undefined) all.set(mark, [element]);
        else list.push(element);
      }
    }
  return all;
}

/** The elements that carry the most telling mark of what the selector styles: an id, a class, a tag. */
export function named(context: ScanContext, selector: string): readonly Element[] {
  const marks = marksOf(selector);
  const mark =
    marks.find((m) => m.startsWith("#")) ??
    marks.find((m) => m.startsWith(".")) ??
    marks.find((m) => /^[a-z]/.test(m));
  return mark === undefined ? [] : (index(context).get(mark) ?? []);
}

/** Whether Tab can land on the element. */
export function tabbable(source: Source, element: Element): boolean {
  const tab = attribute(element, "tabindex");
  if (tab === undefined)
    return INTERACTIVE.has(element.tag) || attribute(element, "contenteditable") !== undefined;
  const value = source.text.slice(tab.range.at, tab.range.end);
  // `tabIndex={covered ? -1 : undefined}`: only a script ever focuses it.
  return !/-\d/.test(value) || /(?<![-\w])\d/.test(value);
}

/** Whether an element the scanner has seen can be reached with Tab; a component's may be. */
export const reachable = (element: Element): boolean =>
  /^[A-Z]|\./.test(element.tag) || element.spread || tabbable(homes.get(element)!, element);
