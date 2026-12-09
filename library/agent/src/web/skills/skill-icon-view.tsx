/**
 * Skill, hook package and plugin icons. An icon belongs to a plugin: the library card and the
 * detail Modal show the plugin's own icon, and an installed skill or hook package shows the icon
 * of the plugin it came from (written into its directory at install time). Where a subject has
 * no icon — a user-authored or zip-imported skill without one, an install older than the icon
 * copy, a custom plugin without an icon file — or its image does not load, the mark falls back
 * to one uniform glyph for its kind: the book for a skill, the hook for a hook package, the
 * puzzle piece for a plugin. The caller names the kind through `fallback`; never a letter or a
 * per-name mark.
 *
 * `SkillIcon` is the bare mark (inline beside a name: the composer's chips and pick list);
 * `SkillTile` is the tinted square the rows and cards lead with — except a plugin's (the kind the
 * puzzle fallback names), which is an app's tile like the App Center's (`AppTileIcon`): our
 * plugins wear their artwork from the UI package's registry (`pluginArtOf`), and any other
 * plugin its own monochrome SVG on the default tile, else the default app icon. A DTO icon is an image the
 * server serves by URL, drawn by the UI package's `ImageIcon`: a monochrome SVG as a mask in the
 * text colour (so line icons follow the ink, as they always have), anything else as itself.
 * Nothing of the icon ever enters the page as markup.
 */
import {
  AppTileIcon,
  GlyphIcon,
  ICONS,
  ImageIcon,
  pluginArtOf,
  type CoverHue,
} from "@prismshadow/penguin-ui";
import type { IconRef } from "@prismshadow/penguin-library-plugin/types";
import { BOOK_ICON } from "@prismshadow/penguin-web/internal";

/**
 * Per-name tile colors (soft tinted tile + colored line-art stroke, light/dark pairs).
 * Icons are stroke=currentColor line art, so the text color paints them; a curated palette
 * replaces the old theme-accent tile, which rendered every skill in one monochrome block.
 * Deterministic: name-hash into the palette (user-created skills get a stable color too),
 * with a few semantic overrides for built-ins where a hue plainly fits.
 */
const SKILL_TILE_COLORS = [
  "bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400",
  "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400",
  "bg-violet-50 text-violet-600 dark:bg-violet-950/60 dark:text-violet-400",
  "bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400",
  "bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400",
  "bg-cyan-50 text-cyan-600 dark:bg-cyan-950/60 dark:text-cyan-400",
  "bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400",
  "bg-teal-50 text-teal-600 dark:bg-teal-950/60 dark:text-teal-400",
] as const;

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
  return h % SKILL_TILE_COLORS.length;
}

export function skillTileColor(name: string): string {
  return SKILL_TILE_COLORS[skillTileIndex(name)]!;
}

/**
 * The cover hue of each palette colour, in palette order: the nearest of the icon tints a
 * generated cover is drawn in, so a plugin's cover and its tile read as one colour.
 */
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

/** A name's generated-cover hue: the hue of the tile colour {@link skillTileColor} gives it. */
export function skillTileHue(name: string): CoverHue {
  return SKILL_TILE_HUES[skillTileIndex(name)]!;
}

/** The bare mark, inline: the icon's image at `size`, else the kind's glyph (`fallback`; the book unless the subject is not a skill). */
export function SkillIcon({
  icon,
  fallback = BOOK_ICON,
  size = 20,
  className = "",
}: {
  icon?: IconRef;
  /** 24×24 line path drawn when there is no icon, or its image does not load: the uniform mark of the subject's kind. */
  fallback?: string;
  size?: number;
  className?: string;
}) {
  return (
    <ImageIcon
      icon={icon}
      size={size}
      className={className}
      fallback={<GlyphIcon d={fallback} size={size} className={className} />}
    />
  );
}

/**
 * The tinted square a row or card leads with: the icon at `glyph` px inside a `size` px box in
 * the name's palette color, or the kind's glyph (`fallback`) when there is none or it does not load.
 * A plugin's (`fallback` the puzzle piece) is the app tile instead, `size` px: the plugin's
 * artwork when we ship it, else its monochrome icon on the default tile, else the default app
 * icon — so a plugin in the market and its app in the App Center read as one set.
 * Decorative — the name beside it is the carrier.
 */
export function SkillTile({
  icon,
  name,
  fallback = BOOK_ICON,
  size = 36,
  glyph = 20,
}: {
  icon?: IconRef;
  /** Names the tile's color. */
  name: string;
  /** 24×24 line path drawn without an icon: the book for a skill, the hook for a hook package, the puzzle piece for a plugin. */
  fallback?: string;
  /** Box edge in px. */
  size?: number;
  /** Icon edge in px. */
  glyph?: number;
}) {
  if (fallback === ICONS.puzzle) {
    const art = pluginArtOf(name);
    return <AppTileIcon art={art} image={art === undefined ? icon : undefined} size={size} />;
  }
  return (
    // ui-glass with the tile anatomy: a theme may frost the square in its own hue (the palette
    // colour's ink is the hue); without a recipe the tinted square stays as it is.
    <span
      aria-hidden
      data-glass="tile"
      style={{ width: size, height: size }}
      className={`ui-glass flex shrink-0 items-center justify-center rounded-lg ${skillTileColor(name)}`}
    >
      <SkillIcon icon={icon} fallback={fallback} size={glyph} />
    </span>
  );
}
