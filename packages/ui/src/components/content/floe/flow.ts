/**
 * How sibling blocks are laid out: which ones share a line, and on the page which ones share a
 * plate. Pure, so the rules are tested without a DOM.
 *
 * - Figures that follow each other stand side by side as one row of columns.
 * - Buttons and badges that follow each other share a line.
 * - Buttons right after an `Evolution` belong to its report ("the standard missed", "undo this
 *   upgrade"): they are drawn in the card's own foot, never loose under it. A `Details` between
 *   the two ("how this was checked") is the report's as well, and opens inside the card.
 * - On the page (outside any plate), figures, progress bars and controls written without a card
 *   gather on one plate until prose or a block of its own interrupts them: a slider and the
 *   figure it drives read as one tool.
 *
 * A group is keyed by its first node, whose id never changes while the reply streams, so a group
 * that grows keeps its place and its state.
 */
import type { FloeElement, FloeName, FloeNode } from "@prismshadow/floe";

export type FlowGroup =
  | { kind: "node"; key: string; node: FloeNode; belongs?: readonly FloeElement[] }
  | { kind: "stats" | "inline" | "loose"; key: string; nodes: readonly FloeElement[] };

const INLINE: ReadonlySet<FloeName> = new Set(["Button", "Badge"]);
const LOOSE: ReadonlySet<FloeName> = new Set([
  "Stat",
  "Progress",
  "Slider",
  "Select",
  "Choice",
  "Toggle",
  "Input",
]);
const LAYOUT: ReadonlySet<FloeName> = new Set(["Row", "Stack", "Grid"]);

/** Blocks that are a plate of their own on the page. */
const PLATED: ReadonlySet<FloeName> = new Set([
  "Card",
  "Tabs",
  "Details",
  "Steps",
  "Timeline",
  "Callout",
  "Form",
  "Evolution",
  "Sessions",
]);

function groupOf(node: FloeNode, onPage: boolean): "node" | "stats" | "inline" | "loose" {
  if (node.kind === "markdown") return "node";
  if (INLINE.has(node.name)) return "inline";
  if (onPage && LOOSE.has(node.name)) return "loose";
  return node.name === "Stat" ? "stats" : "node";
}

/** The siblings as the groups they are drawn in. `State` declares names and takes no place. */
export function flowGroups(nodes: readonly FloeNode[], onPage: boolean): FlowGroup[] {
  const groups: FlowGroup[] = [];
  for (const node of nodes) {
    if (node.kind === "element" && node.name === "State") continue;
    if (node.kind === "markdown" && blank(node.parts)) continue;
    const kind = groupOf(node, onPage);
    const last = groups[groups.length - 1];
    if (
      node.kind === "element" &&
      (node.name === "Button" || node.name === "Details") &&
      last?.kind === "node" &&
      last.node.kind === "element" &&
      last.node.name === "Evolution"
    ) {
      groups[groups.length - 1] = { ...last, belongs: [...(last.belongs ?? []), node] };
      continue;
    }
    if (node.kind === "element" && last !== undefined && last.kind !== "node") {
      // A button after a loose control belongs to it: it stays on the control's plate.
      if (last.kind === kind || (last.kind === "loose" && kind === "inline")) {
        (last.nodes as FloeElement[]).push(node);
        continue;
      }
    }
    groups.push(
      kind === "node" || node.kind === "markdown"
        ? { kind: "node", key: node.id, node }
        : { kind, key: node.id, nodes: [node] },
    );
  }
  return groups;
}

const blank = (parts: readonly unknown[]) =>
  parts.every((part) => typeof part === "string" && part.trim() === "");

/**
 * Whether a Row, Stack or Grid on the page stays invisible because its children are plates of
 * their own; otherwise it is one plate around them. Undefined while nothing in it says which.
 */
export function holdsPlates(node: FloeElement): boolean | undefined {
  let some = false;
  for (const child of node.children) {
    if (child.kind !== "element" || child.name === "State") continue;
    some = true;
    if (PLATED.has(child.name)) return true;
    if (LAYOUT.has(child.name) && holdsPlates(child) === true) return true;
  }
  return some || !node.open ? false : undefined;
}
