/** The hue a name takes on a generated cover, as the plugin library draws one without an image. */

/** A generated cover's tint. */
export type CoverHue = "blue" | "violet" | "pink" | "red" | "orange" | "amber" | "green" | "teal" | "slate";

/** Semantic hue overrides (palette indices) — e.g. the firecrawl flame is amber, not whatever the hash lands on. */
const SKILL_COLOR_OVERRIDES: Record<string, number> = {
  firecrawl: 3,
  "use-firecrawl": 3,
  "data-analysis": 1,
  "web-design": 2,
  "penguin-sdk": 0,
};

/** The palette index a name's tile takes: its override, else its hash. */
function skillTileIndex(name: string): number {
  const override = SKILL_COLOR_OVERRIDES[name];
  if (override !== undefined) return override;
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return h % SKILL_TILE_HUES.length;
}

/** The hues a name's hash picks from, by index. */
const SKILL_TILE_HUES: readonly CoverHue[] = [
  "blue",
  "green",
  "violet",
  "amber",
  "pink",
  "teal",
  "blue",
  "teal",
];

/** A name's generated-cover hue: its override, else its hash's, the same on every machine. */
export function skillTileHue(name: string): CoverHue {
  return SKILL_TILE_HUES[skillTileIndex(name)]!;
}

