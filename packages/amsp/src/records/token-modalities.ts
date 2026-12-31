/**
 * The per-modality breakdown of `TokenCounts` (`modalities`): reading it, summing it, and writing
 * it only where it says something the four sums do not.
 *
 * A record without a breakdown is all text with no tool call — every record written before the
 * breakdown existed reads that way, so nothing on disk is rewritten. A record whose breakdown
 * would say exactly that carries none, so a text-only record is byte for byte what it was.
 * Docs: /docs/amsp-records § "token_usage".
 */
import type { ModalityCounts, TokenCounts, TokenModalities } from "./types.js";

/** The modalities measured in Tokens: every key of `ModalityCounts` but `tool`. */
export const TOKEN_MODALITIES = ["text", "image", "video", "audio"] as const;

/** A bucket with nothing in it. */
export function emptyModalityCounts(): ModalityCounts {
  return { text: 0, image: 0, video: 0, audio: 0, tool: 0 };
}

/** A bucket holding `n` text Tokens and nothing else. */
export function textModalityCounts(n: number): ModalityCounts {
  return { text: n, image: 0, video: 0, audio: 0, tool: 0 };
}

/** Two buckets added modality by modality. */
export function addModalityCounts(a: ModalityCounts, b: ModalityCounts): ModalityCounts {
  return {
    text: a.text + b.text,
    image: a.image + b.image,
    video: a.video + b.video,
    audio: a.audio + b.audio,
    tool: a.tool + b.tool,
  };
}

/** The Tokens of a bucket: text + image + video + audio; tool calls are not Tokens. */
export function modalityTokens(c: ModalityCounts): number {
  return c.text + c.image + c.video + c.audio;
}

/** A record's breakdown: the one it carries, or — when it carries none — its sums as text. */
export function tokenModalitiesOf(counts: TokenCounts): TokenModalities {
  return (
    counts.modalities ?? {
      cache_read: textModalityCounts(counts.cache_read),
      cache_write: textModalityCounts(counts.cache_write),
      output: textModalityCounts(counts.output),
    }
  );
}

const textOnly = (c: ModalityCounts): boolean =>
  c.image === 0 && c.video === 0 && c.audio === 0 && c.tool === 0;

/**
 * The counts a breakdown sums to, carrying the breakdown only when something in it is not text:
 * the one way a `TokenCounts` with `modalities` is built, so its sums always agree with it.
 */
export function tokenCountsOf(m: TokenModalities): TokenCounts {
  const cacheRead = modalityTokens(m.cache_read);
  const cacheWrite = modalityTokens(m.cache_write);
  const output = modalityTokens(m.output);
  const counts: TokenCounts = {
    cache_read: cacheRead,
    cache_write: cacheWrite,
    output,
    total: cacheRead + cacheWrite + output,
  };
  if (!(textOnly(m.cache_read) && textOnly(m.cache_write) && textOnly(m.output))) {
    counts.modalities = {
      cache_read: { ...m.cache_read },
      cache_write: { ...m.cache_write },
      output: { ...m.output },
    };
  }
  return counts;
}
