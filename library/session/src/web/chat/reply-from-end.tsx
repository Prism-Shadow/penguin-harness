/**
 * A long reply still being written, shown again at its end: its last blocks are drawn in the first
 * frame, as many as the screen takes, and the ones above join in slices, each within a frame. Until
 * then a spacer has their room.
 */
import { startTransition, useCallback, useEffect, useRef, useState } from "react";
import type { MarkdownOptions } from "@prismshadow/penguin-kit";
import { transcriptViewport } from "./transcript-rows";

type DrawnBlocks = NonNullable<MarkdownOptions["drawnBlocks"]>;
type Blocks = Parameters<DrawnBlocks>[0];

/** Characters a slice may have: about 3 ms of parsing, building and layout. */
const SLICE_CHARS = 600;

/** About how tall a block is (px), by its length. */
const roomOf = ([start, end]: readonly [number, number]) =>
  16 + Math.ceil((end - start) / 72) * 24;

export function useFromEnd(opening: boolean): DrawnBlocks | undefined {
  /** The first block drawn; null before the blocks are known, 0 once all are. */
  const [from, setFrom] = useState<number | null>(opening ? null : 0);
  const blocksRef = useRef<Blocks>([]);
  const firstRef = useRef<number | null>(null);
  const drawn = useCallback<DrawnBlocks>(
    (blocks) => {
      blocksRef.current = blocks;
      let first = from ?? firstRef.current;
      if (first === null) {
        first = blocks.length;
        for (let room = 0; first > 0 && room < transcriptViewport() * 1.25; first -= 1)
          room += roomOf(blocks[first - 1]!);
        firstRef.current = first;
      }
      if (first === 0) return undefined;
      let height = 0;
      for (let i = 0; i < first; i += 1) height += roomOf(blocks[i]!);
      return {
        from: first,
        to: blocks.length,
        before: <div aria-hidden data-reply-spacer style={{ height, overflowAnchor: "none" }} />,
      };
    },
    [from],
  );
  const filling = from !== 0;
  useEffect(() => {
    if (!filling) return;
    const frame = requestAnimationFrame(function slice() {
      let next = from ?? firstRef.current ?? 0;
      let chars = 0;
      while (next > 0) {
        const [start, end] = blocksRef.current[next - 1]!;
        if (chars > 0 && chars + end - start > SLICE_CHARS) break;
        chars += end - start;
        next -= 1;
      }
      startTransition(() => setFrom(next));
    });
    return () => cancelAnimationFrame(frame);
  }, [filling, from]);
  return filling ? drawn : undefined;
}
