/**
 * The size of a Kubai icon beside the kit's text. Kubai keeps more inner margin than Lucide, so an
 * icon is drawn 18/16 larger than its layout box, a line icon with its stroke scaled down by as
 * much, and a negative margin keeps the box: the two sets match by eye.
 *
 * `box` is in pixels at the default text size and the style is in rem, so an icon grows and
 * shrinks with the reader's text size, as the text beside it and the kit's own icons do.
 */
import type { CSSProperties } from "react";

const SCALE = 18 / 16;

/** The stroke of a Kubai line icon at any `box`, on its 24-unit grid. */
export const KUBAI_STROKE = 1.75 / SCALE;

/** `px` at the default text size, as a length that follows the reader's. */
const rem = (px: number): string => `${px / 16}rem`;

/** The inline size of a Kubai icon in a layout box of `box`, and the number its `size` prop takes. */
export function kubaiSize(box: number): { size: number; style: CSSProperties } {
  const size = box * SCALE;
  return {
    size,
    style: {
      width: rem(size),
      height: rem(size),
      margin: rem((box - size) / 2),
      flexShrink: 0,
    },
  };
}
