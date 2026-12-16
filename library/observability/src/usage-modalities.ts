/**
 * The `usage_records.modalities` column: a request's buckets split by modality, stored as the JSON
 * of `token_usage.request.modalities`, and summed back out of it by the aggregations.
 *
 * NULL is all text with no tool call — every row recorded before the column existed, and every
 * text-only row since — so the sums of text are the bucket sums less the media summed here, and
 * nothing already stored is rewritten. Kept apart from the repo so the SQL it adds to every
 * aggregation and the reading of it back are one piece.
 * Design: specs/05-ARCHITECTURE.md § "用量落库".
 */
import type { ModalityCounts, TokenModalities } from "@prismshadow/penguin-core";
import { tokenCountsOf } from "@prismshadow/penguin-core";

const BUCKETS = ["cache_read", "cache_write", "output"] as const;
const MEDIA = ["image", "video", "audio"] as const;

/** Every summed key: each bucket's media, and the output's tool calls (the only bucket holding any). */
const SUMMED: ReadonlyArray<readonly [(typeof BUCKETS)[number], keyof ModalityCounts]> = [
  ...BUCKETS.flatMap((b) => MEDIA.map((m) => [b, m] as const)),
  ["output", "tool"],
];

const alias = (bucket: string, m: string): string => `m_${bucket}_${m}`;

/** The JSON a row stores, or NULL for a request that was all text. */
export function modalitiesToColumn(m: TokenModalities | undefined): string | null {
  return m === undefined ? null : JSON.stringify(m);
}

/** The SELECT columns summing `column`'s media and tool calls, one aliased sum per key. */
export function modalitySumColumns(column: string): string {
  return SUMMED.map(
    ([b, m]) => `COALESCE(SUM(json_extract(${column}, '$.${b}.${m}')), 0) AS ${alias(b, m)}`,
  ).join(",\n                ");
}

/**
 * The breakdown of one aggregated row: the media and tool calls summed by
 * {@link modalitySumColumns}, and text as the remainder of each bucket's sum. Undefined when the
 * rows summed held nothing but text.
 */
export function modalitiesOfSums(
  r: Record<string, unknown>,
  sums: { cacheRead: number; cacheWrite: number; output: number },
): TokenModalities | undefined {
  const total: Record<(typeof BUCKETS)[number], number> = {
    cache_read: sums.cacheRead,
    cache_write: sums.cacheWrite,
    output: sums.output,
  };
  const split = {} as TokenModalities;
  for (const b of BUCKETS) {
    const c: ModalityCounts = { text: 0, image: 0, video: 0, audio: 0, tool: 0 };
    for (const m of MEDIA) c[m] = Number(r[alias(b, m)] ?? 0);
    if (b === "output") c.tool = Number(r[alias(b, "tool")] ?? 0);
    c.text = Math.max(0, total[b] - c.image - c.video - c.audio);
    split[b] = c;
  }
  return tokenCountsOf(split).modalities;
}
