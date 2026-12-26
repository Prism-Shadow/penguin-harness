/**
 * Context composition rows: the server's estimated parts, re-expressed on the scale the context
 * ring actually shows.
 *
 * The server splits a Session's current model context into six parts and ranks the tools, and
 * the files the file tools named, whose traffic occupies the most of it, sizing everything with
 * a character heuristic rather than a tokenizer (this project bundles none). Taken as counts
 * those figures would contradict the ring, which reports the provider's own measurement; taken
 * as **shares** they are exactly what the ring cannot say. So each part is expressed as its
 * share of the estimate, applied to `now` — the parts add up to the occupancy in the panel
 * header, and the estimate's absolute error never reaches the display.
 *
 * Every per cent has one scale, the header's: the room up to where compaction starts. The parts
 * add up to the header's figure, and with the free room to 100.
 *
 * Pure, no React: unit-tested in test/context-parts.test.ts, rendered by context-gauge.tsx.
 */
import type { SessionContextResponse } from "@prismshadow/penguin-server/api";
/** The six parts, by the DTO field each reads. Callers resolve a key to its label at render time — `S` is a live binding and must not be captured in a module constant. */
export type ContextPartKey =
  | "systemPrompt"
  | "toolDefs"
  | "userMessages"
  | "assistantMessages"
  | "toolRequests"
  | "toolResults";

/**
 * Each part's fill, in the kit's palette for kinds (DESIGN.md Color: `kind-1`…`kind-7`, never the
 * `chart` ramp, which says how much). A part keeps its colour whatever its size and whoever its
 * neighbours are: any two of these six can stand side by side. The Trace timeline paints the
 * model's text and the tools' work in the same two colours; its tool requests cannot be olive,
 * which reads as the warning that marks an approval there.
 */
const CONTEXT_PART_COLORS: Readonly<Record<ContextPartKey, string>> = {
  systemPrompt: "bg-kind-4",
  toolDefs: "bg-kind-2",
  userMessages: "bg-kind-3",
  assistantMessages: "bg-kind-6",
  toolRequests: "bg-kind-5",
  toolResults: "bg-kind-1",
};

/**
 * Display order of the parts, from the fixed prefix every request carries to the traffic that
 * accumulates during a conversation.
 */
export const CONTEXT_PART_KEYS: readonly ContextPartKey[] = [
  "systemPrompt",
  "toolDefs",
  "userMessages",
  "assistantMessages",
  "toolRequests",
  "toolResults",
];

export interface ContextShare {
  /** Estimated tokens re-expressed on the measured scale. */
  tokens: number;
  /** Per cent of the room up to compaction, to one decimal. */
  percent: number;
}

export interface ContextPartShare extends ContextShare {
  key: ContextPartKey;
  /** Background class of this part's bar segment and legend swatch. */
  color: string;
}

export interface ContextToolShare extends ContextShare {
  name: string;
}

export interface ContextFileShare extends ContextShare {
  /** The path as the server spells it: Workspace-relative inside the Workspace, else absolute with `~` for the home directory. */
  path: string;
  /** The last segment of `path`, and the whole of what the row prints — the path itself is the row's tooltip. */
  name: string;
  /** How many `read_file` / `edit_file` / `write_file` calls named the file. */
  ops: { read: number; edit: number; write: number };
}

export interface ContextComposition {
  parts: ContextPartShare[];
  /** The room left before compaction starts. */
  free: ContextShare;
  /** Tools ranked by the context their calls and results occupy: a selection, so they add up to less than the parts. */
  tools: ContextToolShare[];
  /** Files ranked the same way, over the three file tools' calls and results. */
  files: ContextFileShare[];
}

/**
 * How full the context is, in per cent to one decimal: the figure the panel leads with, and the
 * one its parts add up to. It says 100 when the room is gone, not a rounding before, and more
 * than that once the context has grown past the point where compaction starts.
 */
export function contextFill(now: number, basis: number): number {
  return tenths(now, basis) / 10;
}

function tenths(now: number, basis: number): number {
  if (basis <= 0) return 0;
  const used = Math.round((now / basis) * 1000);
  return now < basis ? Math.min(used, 999) : used;
}

/** Prints a share: `9.5%`, `100%`, and `<0.1%` for something too small to count but there. */
export function formatShare({ tokens, percent }: ContextShare): string {
  if (tokens > 0 && percent < 0.1) return "<0.1%";
  return percent === 0 || percent === 100 ? `${percent}%` : `${percent.toFixed(1)}%`;
}

/**
 * Composition rows for a measured occupancy of `now` tokens in a context that compacts at
 * `basis`, or **null** when there is nothing to break down — an estimate of zero (a Session whose
 * context holds no recorded message yet), or a context a completed compaction has closed, whose
 * composition describes what was compacted away rather than what the model now carries.
 */
export function contextComposition(
  data: SessionContextResponse,
  now: number,
  basis: number,
): ContextComposition | null {
  if (data.contextClosed || data.total <= 0) return null;
  const estimates = CONTEXT_PART_KEYS.map((key) => data[key]);
  // Apportioned rather than rounded independently, so both columns land on exactly the figures
  // in the panel's header.
  const used = tenths(now, basis);
  const tokens = apportion(estimates, now);
  const percents = apportion(estimates, used);
  const share = (estimate: number): ContextShare => ({
    tokens: Math.round((estimate / data.total) * now),
    percent: Math.round((estimate / data.total) * used) / 10,
  });
  return {
    parts: CONTEXT_PART_KEYS.map((key, i) => ({
      key,
      color: CONTEXT_PART_COLORS[key],
      tokens: tokens[i] ?? 0,
      percent: (percents[i] ?? 0) / 10,
    })),
    free: { tokens: Math.max(0, basis - now), percent: Math.max(0, 1000 - used) / 10 },
    // Rankings, not partitions: there is nothing to apportion against, so each is simply rounded.
    tools: data.topTools.map((t) => ({ name: t.name, ...share(t.tokens) })),
    files: data.topFiles.map((f) => ({
      path: f.path,
      name: splitFilePath(f.path).name,
      ops: f.ops,
      ...share(f.tokens),
    })),
  };
}

/**
 * Splits a path into its file name and the directory before it, on either separator — a
 * Windows Workspace records backslashes, and the server keeps the platform's own spelling. The
 * directory carries no trailing separator (`src/state` + `config.ts`); a bare file name has an
 * empty one, and a file at the root keeps the root itself (`/` + `hosts`).
 */
export function splitFilePath(p: string): { name: string; dir: string } {
  const cut = Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\"));
  if (cut < 0) return { name: p, dir: "" };
  return { name: p.slice(cut + 1), dir: p.slice(0, Math.max(cut, 1)) };
}

/**
 * Splits `total` across `values` in proportion, as whole numbers that sum to exactly `total`
 * (largest remainder: everyone takes their floor, and the leftover units go to the largest
 * fractional parts first). Independent rounding would leave the column short or over by a few
 * units — visible as a percentage column adding up to 102.
 */
function apportion(values: readonly number[], total: number): number[] {
  const sum = values.reduce((n, v) => n + v, 0);
  if (sum <= 0) return values.map(() => 0);
  const exact = values.map((v) => (v / sum) * total);
  const out = exact.map((v) => Math.floor(v));
  let left = Math.round(total) - out.reduce((n, v) => n + v, 0);
  const order = exact
    .map((v, i) => ({ i, frac: v - Math.floor(v) }))
    // Index breaks ties so the leftover always lands on the same part for the same input.
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    out[i] = (out[i] ?? 0) + 1;
    left -= 1;
  }
  return out;
}
