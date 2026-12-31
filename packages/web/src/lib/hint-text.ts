/**
 * What a hover hint reads off the page (content-hint.ts): the hint an element asks for with
 * `data-tooltip`, whether it may show, and the lines a page shortened, which show their whole text.
 *
 * A hint shows only for an element with no visible text of its own, or one whose text is cut off: a
 * label the reader can already read in full gets none. The exception is a hint marked
 * `data-tooltip-extra`, which says what the screen does not show (a consequence, a shortcut, the
 * full value behind an abbreviation). A hint that repeats the visible words is never marked.
 */

const HINT_ATTR = "data-tooltip";
const EXTRA_ATTR = "data-tooltip-extra";
/** A subtree whose hint someone else decides, such as a title that scrolls its own tail into view. */
const OWNED_ATTR = "data-tooltip-owned";

/** Which side of its element the hint stands on. */
export type HintPlacement = "right" | "bottom";
/** A control's name, a line of code its row cut off, or prose a row cut off. */
export type HintContent = "label" | "code" | "text";

/** A box that may clip its content: the four numbers a truncation check reads. */
export interface ClipBox {
  scrollWidth: number;
  clientWidth: number;
  scrollHeight: number;
  clientHeight: number;
}

/** Layout reports up to a pixel of overflow for text that fits (line boxes, rounding). */
const CUT_SLACK_PX = 1;

/** Whether a box's content runs past its visible area: its text is cut off. */
export function isCutOff(box: ClipBox): boolean {
  return (
    box.scrollWidth > box.clientWidth + CUT_SLACK_PX ||
    box.scrollHeight > box.clientHeight + CUT_SLACK_PX
  );
}

/**
 * The tooltip rule: a hint shows only where its words are not already on screen — for an
 * element that shows no text of its own (an icon-only control, a chart mark, a status glyph)
 * or one whose visible text is cut off. An element whose text is fully visible gets no hint:
 * one that repeats what the reader can see is noise. The exception is `extra`, a hint the
 * caller marked as carrying what the screen does not show (a consequence, a shortcut, the full
 * value behind an abbreviation, what a state means), which shows whatever the text. `boxes`
 * are the element and its descendants, measured when the hint would open, since a column
 * resize can cut a label off or give it back at any time.
 */
export function hintAllowed(visibleText: string, boxes: Iterable<ClipBox>, extra = false): boolean {
  if (extra || visibleText.trim() === "") return true;
  for (const box of boxes) if (isCutOff(box)) return true;
  return false;
}

/** Text a reader cannot see: screen-reader-only copy, or anything the page does not render. */
function unseen(node: Element | null): boolean {
  if (node === null) return false;
  if (node.closest(".sr-only") !== null) return true;
  const check = (node as { checkVisibility?: () => boolean }).checkVisibility;
  return check !== undefined && !check.call(node);
}

/** The part of a DOM node `readingText` walks; structural, so a hand-built tree serves too. */
export interface ReadingNode {
  nodeType: number;
  nodeValue: string | null;
  childNodes: ArrayLike<ReadingNode>;
  localName?: string;
  getAttribute?(name: string): string | null;
  classList?: { contains(token: string): boolean };
  checkVisibility?(): boolean;
}

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;

/**
 * Whether an element's text is out of the reading: an SVG's (its text is part of a picture),
 * anything hidden from assistive technology (a mark or a count drawn as an icon, its control
 * named elsewhere), screen-reader-only copy, and anything the page does not render.
 */
function outOfReading(el: ReadingNode): boolean {
  return (
    el.localName === "svg" ||
    el.getAttribute?.("aria-hidden") === "true" ||
    el.classList?.contains("sr-only") === true ||
    el.checkVisibility?.() === false
  );
}

/** The words a reader reads in a subtree: its text, minus any inside an element out of the reading. */
export function readingText(node: ReadingNode): string {
  if (node.nodeType === TEXT_NODE) return node.nodeValue ?? "";
  if (node.nodeType !== ELEMENT_NODE || outOfReading(node)) return "";
  let text = "";
  for (let i = 0; i < node.childNodes.length; i++) text += readingText(node.childNodes[i]!);
  return text;
}

/** Whether an element's `data-tooltip` is marked as adding to its visible text. */
function marksExtra(el: Pick<Element, "getAttribute">): boolean {
  const value = el.getAttribute(EXTRA_ATTR);
  return value !== null && value !== "false";
}

/** The boxes of an element and its descendants that can clip text, measured only as read. */
function* clipBoxes(el: Element): Generator<ClipBox> {
  for (const node of [el, ...el.querySelectorAll("*")]) {
    // An inline box or a hidden one has no area to clip, and a screen-reader-only span is
    // clipped on purpose — neither says the visible text was cut.
    if (node instanceof HTMLElement && node.clientWidth > 0 && !unseen(node)) yield node;
  }
}

/**
 * `hintAllowed`, with its inputs read off the element at the moment the hint would open;
 * `extra` is the caller's mark that the hint adds to the visible text.
 */
export function hintAllowedFor(el: Element, extra = false): boolean {
  return hintAllowed(readingText(el), clipBoxes(el), extra);
}

/** The computed styles that say how an element sets its text: the part of a CSSStyleDeclaration read here. */
export interface LineStyle {
  textOverflow: string;
  /** `-webkit-line-clamp`: `none`, or the number of lines kept. */
  lineClamp: string;
  fontFamily: string;
}

/** Whether an element shortens its own text: an ellipsis (`truncate`) or a line clamp. */
export function shortensText(style: LineStyle): boolean {
  return (
    style.textOverflow === "ellipsis" || (style.lineClamp !== "" && style.lineClamp !== "none")
  );
}

/** The part of a DOM element the search for a shortened line walks; structural, so a hand-built tree serves too. */
export interface LineNode {
  parentElement: LineNode | null;
  hasAttribute(name: string): boolean;
  matches(selector: string): boolean;
  querySelectorAll(selector: string): ArrayLike<LineNode>;
}

/** How far up from the hovered node a shortened line is looked for. */
const LINE_SEARCH_DEPTH = 4;

/**
 * How many of a control's descendants are looked through for its shortened line: a row button
 * holds a title, a description and a few marks, never a whole panel.
 */
const LINE_SEARCH_WITHIN = 40;

/** A control a pointer or focus rests on as a whole, so the line inside it is what is asked about. */
const CONTROL_SELECTOR =
  "button, a[href], [role='button'], [role='menuitem'], [role='option'], [role='tab'], summary";

/** What a hovered or focused node asks about when it carries no hint: where it rests, and the lines that may be cut off there. */
export interface LineSubject<T> {
  /** The element the pointer or focus rests on as far as the hint goes: the line, or the control holding the lines. */
  at: T;
  /** The shortened lines, in document order; the first one cut off when the hint would open is shown. */
  lines: T[];
}

/**
 * The shortened lines a hovered or focused node stands for, or null: the node or one of its
 * nearest ancestors when that one shortens its text, else — for a control, which is asked about
 * as a whole — every line inside it that does (a row's title and its description). Nothing
 * inside a subtree marked `data-tooltip-owned` counts. Whether a line is actually cut off is
 * measured later, when the hint would open, since a resize can cut it off or give it back.
 */
export function shortenedLines<T extends LineNode>(
  start: T,
  styleOf: (node: T) => LineStyle,
): LineSubject<T> | null {
  let node: T | null = start;
  let clamped: T | null = null;
  for (let depth = 0; node !== null && depth <= LINE_SEARCH_DEPTH; depth++) {
    if (node.hasAttribute(OWNED_ATTR)) return null;
    if (clamped === null && shortensText(styleOf(node))) clamped = node;
    node = node.parentElement as T | null;
  }
  if (clamped !== null) return { at: clamped, lines: [clamped] };
  if (!start.matches(CONTROL_SELECTOR)) return null;
  const inside = start.querySelectorAll("*");
  const lines: T[] = [];
  for (let i = 0; i < inside.length && i < LINE_SEARCH_WITHIN; i++) {
    const candidate = inside[i] as T;
    if (shortensText(styleOf(candidate)) && !ownedWithin(candidate, start)) lines.push(candidate);
  }
  return lines.length === 0 ? null : { at: start, lines };
}

/** Whether `node`, or an ancestor of it up to and including `root`, is marked `data-tooltip-owned`. */
function ownedWithin(node: LineNode, root: LineNode): boolean {
  for (let at: LineNode | null = node; at !== null; at = at.parentElement) {
    if (at.hasAttribute(OWNED_ATTR)) return true;
    if (at === root) return false;
  }
  return false;
}

/**
 * The request for a shortened line's whole text: its reading text, in the code panel when the
 * line is set in a monospace face (a path, a command), in the text panel otherwise,
 * below the line.
 */
export function lineRequest(text: string, style: LineStyle): HintRequest | null {
  const label = text.trim();
  if (label === "") return null;
  return {
    label,
    content: /mono/i.test(style.fontFamily) ? "code" : "text",
    placement: "bottom",
    extra: false,
  };
}

export interface HintRequest {
  label: string;
  content: HintContent;
  placement: HintPlacement;
  /** Marked `data-tooltip-extra`: the hint adds to the visible text, so it opens over it. */
  extra: boolean;
}

/** Reads an element's `data-tooltip` request, or null when it carries none (or an empty one). */
export function hintRequest(el: Pick<Element, "getAttribute">): HintRequest | null {
  const label = el.getAttribute(HINT_ATTR);
  if (label === null || label.trim() === "") return null;
  const content = el.getAttribute(`${HINT_ATTR}-content`);
  const placement = el.getAttribute(`${HINT_ATTR}-placement`);
  return {
    label,
    content: content === "code" || content === "text" ? content : "label",
    placement: placement === "right" ? "right" : "bottom",
    extra: marksExtra(el),
  };
}
