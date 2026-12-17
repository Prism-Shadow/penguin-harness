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
 * `SkillTile` is the muted square the rows and cards lead with; a plugin's full-colour icon
 * (`colorIcon`), when it has one, fills that square instead. A DTO icon is an image the
 * server serves by URL, drawn by `IconImage` below: a monochrome SVG as a mask in the
 * text colour (so line icons follow the ink, as they always have), anything else as itself.
 * Nothing of the icon ever enters the page as markup.
 */
import { useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "@prismshadow/penguin-kit";
import { BookOpenIcon, type LucideIcon } from "lucide-react";
import type { IconRef } from "@prismshadow/penguin-library-plugin/types";

/** A generated cover's hue (the plugin cover's palette), named as the cover names it. */
export type { CoverHue } from "./skill-tile-colors";
export { skillTileColor, skillTileHue } from "./skill-tile-colors";

/** The mark drawn when an image is unavailable. */
export type SkillFallback = LucideIcon;

/** A URL as a CSS `url()`: a quote, a backslash or a line break in it is escaped. */
function cssUrl(url: string): string {
  return `url("${url.replace(/["\\\n\r\f]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `)}")`;
}

/**
 * An icon the server serves by URL, at `size` px: a monochrome SVG (`tint`) as a mask in the text
 * colour, anything else as itself; the kind's mark when there is none or its image fails to load.
 * Nothing of the image ever enters the page as markup.
 */
export function IconImage({
  icon,
  size,
  fallback,
  className,
}: {
  icon?: IconRef | null | undefined;
  size: number;
  fallback: ReactNode;
  className?: string;
}) {
  // Keyed by URL: a new icon (a new revision) is tried afresh.
  const [failed, setFailed] = useState<string | null>(null);
  if (icon == null || failed === icon.url) return <>{fallback}</>;
  const fail = () => setFailed(icon.url);
  const box: CSSProperties = { width: size, height: size, display: "block", flexShrink: 0 };
  if (!icon.tint) {
    return (
      <img
        src={icon.url}
        alt=""
        aria-hidden
        width={size}
        height={size}
        draggable={false}
        decoding="async"
        onError={fail}
        style={{ ...box, objectFit: "contain" }}
        className={className}
      />
    );
  }
  const mask = cssUrl(icon.url);
  return (
    <span
      aria-hidden
      className={className}
      style={{
        ...box,
        backgroundColor: "currentColor",
        maskImage: mask,
        WebkitMaskImage: mask,
        maskSize: "contain",
        WebkitMaskSize: "contain",
        maskRepeat: "no-repeat",
        WebkitMaskRepeat: "no-repeat",
        maskPosition: "center",
        WebkitMaskPosition: "center",
      }}
    >
      {/* A mask that fails to load says nothing; this request for the same image is what does. */}
      <img src={icon.url} alt="" hidden onError={fail} />
    </span>
  );
}

/** The bare mark, inline: the icon's image at `size`, else the kind's mark (`fallback`; the book unless the subject is not a skill). */
export function SkillIcon({
  icon,
  fallback,
  size = 20,
  className = "",
}: {
  icon?: IconRef;
  /** Drawn when there is no icon, or its image does not load: the uniform mark of the subject's kind. */
  fallback?: SkillFallback;
  size?: number;
  className?: string;
}) {
  const Fallback = fallback ?? BookOpenIcon;
  return (
    <IconImage
      icon={icon}
      size={size}
      className={className}
      fallback={
        <Fallback
          aria-hidden
          strokeWidth={1.75}
          style={{ width: size, height: size }}
          className={cn("shrink-0", className)}
        />
      }
    />
  );
}

/**
 * The square a row or card leads with: the icon at `glyph` px inside a `size` px box on the muted
 * tile, or the kind's mark (`fallback`) when there is none or it does not load. Decorative — the
 * name beside it is the carrier. `name` is kept for callers; the tile no longer takes a colour per
 * name, since colour is for status and the sidebar's destinations.
 */
export function SkillTile({
  icon,
  colorIcon,
  name: _name,
  fallback,
  size = 36,
  glyph = 20,
}: {
  icon?: IconRef;
  /** A plugin's full-colour icon: drawn filling the tile before `icon`, the tile again if it fails to load. */
  colorIcon?: IconRef | undefined;
  /** The subject's name (kept for callers). */
  name: string;
  /** Drawn without an icon: the book for a skill, the hook for a hook package, the puzzle piece for a plugin. */
  fallback?: SkillFallback;
  /** Box edge in px. */
  size?: number;
  /** Icon edge in px. */
  glyph?: number;
}) {
  const tile = (
    <span
      aria-hidden
      style={{ width: size, height: size }}
      className="flex shrink-0 items-center justify-center rounded-lg bg-muted text-foreground"
    >
      <SkillIcon icon={icon} fallback={fallback} size={glyph} />
    </span>
  );
  if (colorIcon === undefined || colorIcon.tint) return tile;
  return (
    <IconImage icon={colorIcon} size={size} fallback={tile} className="rounded-lg object-cover" />
  );
}
