/**
 * The tile a third party's monochrome icon wears. Our apps each have a drawing of their own; an
 * app or plugin we do not ship that brings a monochrome SVG is drawn as that mark in white on a
 * saturated tile, as a phone draws its apps, so a home screen full of them reads as varied as ours
 * rather than as a row of one ink on white. The tile is picked from the app's key (its id, else
 * its icon's address) by a stable hash, so one app wears the same tile on every surface and on
 * every visit, and two apps side by side usually differ.
 */
import { PIGMENTS, type AppHue } from "./app-art-palette";

/** The tiles a monochrome mark may wear: saturated enough to carry white (no yellow, no white). */
export const MARK_TILES = [
  "blue",
  "sky",
  "green",
  "teal",
  "orange",
  "red",
  "purple",
  "graphite",
] as const satisfies readonly AppHue[];

export type MarkTile = (typeof MARK_TILES)[number];

/** The tile for the app keyed `key`: FNV-1a over its UTF-16 units, so it never moves. */
export function markTileOf(key: string): MarkTile {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return MARK_TILES[(hash >>> 0) % MARK_TILES.length]!;
}

/** The key colour of a mark's tile, for a field that mixes it into the page's own surface. */
export function markTileHue(tile: MarkTile): string {
  return PIGMENTS[tile][500];
}
