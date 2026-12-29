/**
 * Streaming text that fades in as it arrives. Every stretch of text that a `fade` reveal puts on
 * screen (stream-reveal.ts) is an arrival: where it starts in the source, and when it came on the
 * frame clock. While it is young, its text is a run of its own that carries `data-arrive`, and the
 * kit's reader.css fades that in. An element that began in a live arrival (a list item, a table, a
 * link) carries the mark itself, so its bullet and rules fade with its text.
 */

/** A stretch of text the reveal put on screen: where it starts in the text and when (ms). */
export interface RevealArrival {
  readonly start: number;
  readonly at: number;
}

const ARRIVE = "data-arrive";
const stamp = (at: number): string => String(Math.round(at));

/** The mark each element's fade was last pinned to. */
const pinned = new WeakMap<Element, string>();

/**
 * Has a run's fade begin when the run arrived. React draws some runs with an element that another run
 * had, or a frame late, and a fade that began with its element would play again or lag behind.
 */
export function pinArrival(run: Element): void {
  const mark = run.getAttribute(ARRIVE);
  if (mark === null) return;
  for (const animation of run.getAnimations()) {
    // Not what a script plays on the same element: a page that slides carries its paragraphs so.
    if (!(animation instanceof CSSAnimation)) continue;
    if (animation.startTime !== Number(mark)) animation.startTime = Number(mark);
    pinned.set(run, mark);
  }
}

/** The runs that are new in `host`. Called after a commit, before it is painted. */
export function pinArrivals(host: Element): void {
  for (const run of host.querySelectorAll(`[${ARRIVE}]`))
    if (pinned.get(run) !== run.getAttribute(ARRIVE)) pinArrival(run);
}

// ---- the rehype pass ----

interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
  position?: { start: { offset?: number }; end: { offset?: number } };
}

/**
 * Where a text node's characters sit in the source. Inline code and inline math have a position
 * only as an element, delimiters included: those are taken off both ends alike.
 */
function textRange(node: HastNode, parent: HastNode): [number, number] | null {
  const isCode = parent.tagName === "code";
  const box = node.position ?? (isCode ? parent.position : undefined);
  const start = box?.start.offset;
  const end = box?.end.offset;
  if (start === undefined || end === undefined) return null;
  const pad = isCode ? Math.max(0, Math.floor((end - start - (node.value?.length ?? 0)) / 2)) : 0;
  return [start + pad, end - pad];
}

/**
 * A text node cut at the start of each arrival after `inherited`, the one its nearest marked ancestor
 * came with. An offset is counted from the end of the text, where the new characters are: escapes
 * and entities earlier in it, longer in the source than on screen, don't shift the cut.
 */
function splitText(
  node: HastNode,
  parent: HastNode,
  inherited: number,
  arrivals: readonly RevealArrival[],
): HastNode[] {
  const range = textRange(node, parent);
  const value = node.value ?? "";
  if (range === null) return [node];
  const [from, end] = range;
  const cuts = arrivals
    .slice(inherited + 1)
    .filter(({ start }) => start < end)
    .map(({ start, at }) => {
      const index = value.length - (end - Math.max(start, from));
      return { index: Math.min(Math.max(0, index), value.length), at };
    });
  if (cuts.length === 0) return [node];
  const pieces: HastNode[] = [];
  const text = (piece: string): HastNode => ({ type: "text", value: piece });
  if (cuts[0]!.index > 0) pieces.push(text(value.slice(0, cuts[0]!.index)));
  cuts.forEach(({ index, at }, i) => {
    const piece = value.slice(index, cuts[i + 1]?.index);
    if (piece === "") return;
    const properties = { dataArrive: stamp(at) };
    pieces.push({ type: "element", tagName: "span", properties, children: [text(piece)] });
  });
  return pieces;
}

/** Marks what arrived under `parent`. What ends before the first live arrival stays as it was. */
function mark(parent: HastNode, inherited: number, arrivals: readonly RevealArrival[]): void {
  parent.children = parent.children?.flatMap((child) => {
    const end = child.position?.end.offset;
    if (end !== undefined && end <= arrivals[0]!.start) return [child];
    if (child.type === "text") return splitText(child, parent, inherited, arrivals);
    // The kit draws a fence from its text alone.
    if (child.type !== "element" || child.tagName === "pre") return [child];
    const start = child.position?.start.offset;
    const own = start === undefined ? -1 : arrivals.findLastIndex((a) => a.start <= start);
    if (own > inherited)
      child.properties = { ...child.properties, dataArrive: stamp(arrivals[own]!.at) };
    mark(child, Math.max(own, inherited), arrivals);
    return [child];
  });
}

/** The rehype pass: `arrivals` are the live runs, in order, as offsets into the Markdown source. */
export function rehypeStreamArrivals({ arrivals }: { arrivals: readonly RevealArrival[] }) {
  return (tree: HastNode): void => {
    if (arrivals.length > 0) mark(tree, -1, arrivals);
  };
}
