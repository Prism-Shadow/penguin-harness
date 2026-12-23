/** Finding a place by name. Both languages are searched, whichever one the page is in. */
import type { NodeSummary } from "../../../../docs/map/src/types";
import type { NodeIndex } from "./views/types";

export interface Found {
  id: string;
  score: number;
}

const fold = (text: string) => text.toLocaleLowerCase("en").normalize("NFKC");

function scoreWord(node: NodeSummary, word: string): number {
  const titles = [node.title.zh, node.title.en].map(fold);
  if (titles.includes(word)) return 100;
  if (titles.some((title) => title.startsWith(word))) return 60;
  if (titles.some((title) => title.split(/[\s\-/]+/).some((part) => part.startsWith(word))))
    return 40;
  if (titles.some((title) => title.includes(word))) return 30;
  if (fold(node.id).includes(word)) return 15;
  if (fold(node.line.zh).includes(word) || fold(node.line.en).includes(word)) return 10;
  return 0;
}

/** How deep a place lies: of two equal matches the one nearer the world comes first. */
function depthOf(nodes: NodeIndex, node: NodeSummary): number {
  let depth = 0;
  for (let at = node.parent; at !== null; at = nodes.get(at)?.parent ?? null) depth++;
  return depth;
}

export function findPlaces(nodes: NodeIndex, query: string, limit = 12): Found[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const found: Found[] = [];
  for (const node of nodes.values()) {
    const scores = words.map((word) => scoreWord(node, word));
    if (scores.includes(0)) continue;
    const total = scores.reduce((sum, score) => sum + score, 0);
    // The capabilities are what most readers look for; a planned place is not there yet.
    const kind = node.kind === "capability" ? 6 : node.status === "planned" ? -20 : 0;
    found.push({ id: node.id, score: total + kind - depthOf(nodes, node) });
  }
  return found.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1)).slice(0, limit);
}

/** Every occurrence of the query's words, merged, for marking a result's text. */
export function matchRanges(text: string, query: string): { start: number; end: number }[] {
  const lower = text.toLocaleLowerCase("en");
  if (lower.length !== text.length) return [];
  const hits: { start: number; end: number }[] = [];
  for (const word of query.toLocaleLowerCase("en").split(/\s+/).filter(Boolean))
    for (let at = lower.indexOf(word); at >= 0; at = lower.indexOf(word, at + word.length))
      hits.push({ start: at, end: at + word.length });
  hits.sort((a, b) => a.start - b.start);
  const merged: typeof hits = [];
  for (const hit of hits) {
    const last = merged[merged.length - 1];
    if (last && hit.start <= last.end) last.end = Math.max(last.end, hit.end);
    else merged.push({ ...hit });
  }
  return merged;
}
