/**
 * Skill, hook package and plugin icons: an image served by URL (`ImageIcon`), falling back to one
 * uniform glyph for its kind (`ICONS.bookOpen` for a skill, `ICONS.fishHook` for a hook package,
 * `ICONS.puzzle` for a plugin).
 *
 * `SkillIcon` is the bare mark; `SkillTile` is the tinted square rows and cards lead with (or
 * `AppTileIcon` when `fallback === ICONS.puzzle`, so plugins and App Center tiles share one set).
 */
import { AppTileIcon } from "../app-tile-icon/app-tile-icon";
import { pluginArtOf } from "../app-tile-icon/app-art-registry";
import { avatarTileOfHue, type AvatarTile } from "../avatars/avatar";
import { GlyphIcon } from "../glyph-icon/glyph-icon";
import { ICONS } from "../icons";
import { ImageIcon, type ImageIconSource } from "../image-icon/image-icon";

/** Deterministic curated hues (degrees) matching the 8-slot skill tile palette. */
const SKILL_TILE_HUES = [200, 152, 262, 38, 348, 190, 238, 174] as const;

const SKILL_HUE_OVERRIDES: Record<string, number> = {
  firecrawl: 3,
  "use-firecrawl": 3,
  "data-analysis": 1,
  "web-design": 2,
  "penguin-sdk": 0,
};

function skillTileIndex(name: string): number {
  const override = SKILL_HUE_OVERRIDES[name];
  if (override !== undefined) return override;
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return h % SKILL_TILE_HUES.length;
}

/** Deterministic identity tile colours (translucent tint + WCAG-AA light/dark ink) for a skill name. */
export function skillTileColors(name: string): AvatarTile {
  return avatarTileOfHue(SKILL_TILE_HUES[skillTileIndex(name)]!);
}

export function SkillIcon({
  icon,
  fallback = ICONS.bookOpen,
  size = 20,
  className = "",
}: {
  icon?: ImageIconSource;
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

export function SkillTile({
  icon,
  colorIcon,
  name,
  fallback = ICONS.bookOpen,
  size = 36,
  glyph = 20,
}: {
  icon?: ImageIconSource;
  colorIcon?: ImageIconSource | undefined;
  name: string;
  fallback?: string;
  size?: number;
  glyph?: number;
}) {
  if (fallback === ICONS.puzzle) {
    const art = pluginArtOf(name);
    return (
      <AppTileIcon
        art={art}
        image={art === undefined ? icon : undefined}
        colorImage={art === undefined ? colorIcon : undefined}
        size={size}
      />
    );
  }
  const tile = skillTileColors(name);
  return (
    <span
      aria-hidden
      data-glass="tile"
      style={{ width: size, height: size, backgroundColor: tile.bg, color: tile.ink }}
      className="ui-glass flex shrink-0 items-center justify-center rounded-lg"
    >
      <SkillIcon icon={icon} fallback={fallback} size={glyph} />
    </span>
  );
}
