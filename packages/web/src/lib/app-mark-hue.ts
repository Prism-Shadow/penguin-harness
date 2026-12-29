/**
 * The saturated tile a monochrome mark wears on an app icon (the kit's `AppIcon` `hue`), picked
 * from an entry's key by a stable hash: upstream main's `markTileOf`, FNV-1a over the key's UTF-16
 * units in main's tile order, so one entry keeps its tile on every surface and on every visit, and
 * neighbours usually differ. A third party's app, a plugin's panel, a module's system page and an
 * organization's mark all pick their tile here.
 */
import type { AppIconHue } from "@prismshadow/penguin-kit";

const MARK_HUES: readonly AppIconHue[] = [
  "blue",
  "sky",
  "green",
  "teal",
  "orange",
  "red",
  "purple",
  "graphite",
];

export function markHueOf(key: string): AppIconHue {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return MARK_HUES[(hash >>> 0) % MARK_HUES.length]!;
}
