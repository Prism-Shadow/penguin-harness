/**
 * A plugin's cover, wherever one is drawn: a market card, the selected carousel (its slide and
 * its rail), the detail's hero. The picture the market's curation names for the plugin's
 * package (`PluginMarketResponse.art`) when there is one; otherwise — no curation answer yet, no
 * picture for this package, or a picture that does not load — the generated cover, in the
 * plugin's tile hue (slate for a server module with no library part, which has no tile colour of
 * its own), with the plugin's icon on its tile (plugin-market.ts `marketIcon`; the product logo
 * there for a plugin with none) and the product logo in the corner.
 *
 * While an authored picture is on its way the box holds a flat field — the picture's own `tone`
 * when the curation knows it, else the hue's — and the picture fades in over it; the generated
 * drawing is never shown first and then replaced. The box keeps its 16:9 ratio in every state,
 * so nothing around it moves. The generated cover measures itself (container units), so its tile
 * and mark keep their proportions from a rail thumbnail to a hero.
 *
 * The hues are content colour, as a plugin's own icon is: the generated field stands in for a
 * picture, so it is drawn in the plugin's hue rather than in the interface's tokens.
 */
import { useState, type CSSProperties, type ReactNode } from "react";
import { PuzzleIcon } from "lucide-react";
import { cn, useColorMode } from "@prismshadow/penguin-kit";
import type { IconRef, PluginArt } from "@prismshadow/penguin-library-plugin/types";
import { PENGUIN_LOGO_URL } from "@prismshadow/penguin-web/internal";
import { SkillTile, skillTileHue } from "@prismshadow/penguin-web/internal-hub";
import type { PluginRow } from "./plugin-groups";
import { marketIcon } from "./plugin-market";
import { rowIcon } from "./plugin-marks";

/** A plugin's icon on its coloured tile (the Skills' tile), the puzzle piece without an icon. */
export function PluginTile({
  row,
  size = 36,
  glyph = 20,
}: {
  row: PluginRow;
  /** Box edge in px. */
  size?: number;
  /** Icon edge in px. */
  glyph?: number;
}) {
  return (
    <SkillTile
      icon={rowIcon(row)}
      name={row.name}
      fallback={PuzzleIcon}
      size={size}
      glyph={glyph}
    />
  );
}

/** An authored cover: the full picture, its thumbnail when there is one, and its dominant colour. */
export interface CoverSource {
  src: string;
  thumb?: string;
  tone?: string;
}

/** The authored cover the curation names; null without one. */
export function coverSource(art: PluginArt | null | undefined): CoverSource | null {
  const cover = art?.cover;
  if (cover === undefined) return null;
  return {
    src: cover.url,
    ...(cover.thumbUrl !== undefined ? { thumb: cover.thumbUrl } : {}),
    ...(cover.tone !== undefined ? { tone: cover.tone } : {}),
  };
}

/** Each hue in the light theme and in the dark one: the icon tints the generated covers use. */
const HUES: Readonly<Record<string, readonly [onLight: string, onDark: string]>> = {
  blue: ["oklch(58.5% 0.115 255)", "oklch(72% 0.095 255)"],
  violet: ["oklch(59.5% 0.12 295)", "oklch(72% 0.1 295)"],
  pink: ["oklch(60% 0.12 350)", "oklch(72% 0.1 350)"],
  red: ["oklch(60% 0.13 22)", "oklch(72% 0.11 22)"],
  orange: ["oklch(59.5% 0.125 48)", "oklch(72% 0.105 50)"],
  amber: ["oklch(59% 0.115 78)", "oklch(72% 0.1 80)"],
  green: ["oklch(57.5% 0.105 150)", "oklch(72% 0.09 150)"],
  teal: ["oklch(57.5% 0.085 190)", "oklch(72% 0.075 190)"],
  slate: ["oklch(58.5% 0.03 250)", "oklch(72% 0.025 250)"],
};

const MOTIFS = ["rings", "dots", "bands", "tiles"] as const;
type Motif = (typeof MOTIFS)[number];

/**
 * A well-mixed hash of the seed (FNV-1a, then an avalanche): names that share a long suffix — a
 * family of `*-rsi-toolkit` plugins — still spread over the motifs.
 */
function hash(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return h >>> 0;
}

const motifOf = (seed: string): Motif => MOTIFS[Math.floor(hash(seed) / 8) % MOTIFS.length]!;

/** The motifs, on a 160 × 90 field; the tiles keep the lower-left corner clear for the mark. */
const MOTIF: Record<Motif, ReactNode> = {
  rings: (
    <g fill="none">
      <circle cx="132" cy="78" r="22" />
      <circle cx="132" cy="78" r="38" />
      <circle cx="132" cy="78" r="54" />
      <circle cx="132" cy="78" r="70" />
    </g>
  ),
  dots: (
    <g stroke="none" fill="currentColor">
      {Array.from({ length: 6 }, (_, row) =>
        Array.from({ length: 11 }, (_, col) => (
          <circle key={`${row}-${col}`} cx={10 + col * 14} cy={10 + row * 14} r="0.9" />
        )),
      )}
    </g>
  ),
  bands: (
    <g stroke="none" fill="currentColor" opacity="0.55">
      <rect x="96" y="-30" width="13" height="160" transform="rotate(32 100 45)" />
      <rect x="122" y="-30" width="7" height="160" transform="rotate(32 100 45)" />
      <rect x="140" y="-30" width="20" height="160" transform="rotate(32 100 45)" />
    </g>
  ),
  tiles: (
    <g fill="none">
      <rect x="10" y="10" width="26" height="18" rx="3" />
      <rect x="116" y="8" width="34" height="22" rx="3" />
      <rect x="124" y="56" width="26" height="26" rx="3" />
      <rect x="16" y="44" width="30" height="18" rx="3" />
    </g>
  ),
};

/** A URL as a CSS `url()`: a quote, a backslash or a line break in it is escaped. */
function cssUrl(url: string): string {
  return `url("${url.replace(/["\\\n\r\f]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `)}")`;
}

/**
 * A plugin's icon as an image: an `<img>`, or — for a monochrome SVG (`tint`) — a mask in the
 * text colour. It fills its box; `fallback` is drawn without an icon or when the image fails.
 */
export function PluginIconImage({
  icon,
  fallback,
  className = "",
}: {
  icon: IconRef | null | undefined;
  fallback: ReactNode;
  className?: string;
}) {
  // Keyed by URL: a new icon (a new revision) is tried afresh.
  const [failed, setFailed] = useState<string | null>(null);
  if (icon == null || failed === icon.url) return <>{fallback}</>;
  const fail = () => setFailed(icon.url);
  if (!icon.tint) {
    return (
      <img
        src={icon.url}
        alt=""
        aria-hidden
        draggable={false}
        decoding="async"
        onError={fail}
        className={cn("block size-full object-contain", className)}
      />
    );
  }
  const mask = cssUrl(icon.url);
  return (
    <span
      aria-hidden
      className={cn("block size-full bg-current", className)}
      style={{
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

/** The generated cover's drawing: the motif, the icon on its tile, the logo's mark. */
function GeneratedArt({ seed, icon }: { seed: string; icon: IconRef | null }) {
  const puzzle = <PuzzleIcon className="size-full" strokeWidth={1.7} />;
  return (
    <div aria-hidden className="absolute inset-0 grid place-items-center">
      <svg
        className="absolute inset-0 size-full opacity-30"
        viewBox="0 0 160 90"
        preserveAspectRatio="xMidYMid slice"
        stroke="currentColor"
        strokeWidth={0.7}
      >
        {MOTIF[motifOf(seed)]}
      </svg>
      <span className="relative grid aspect-square w-[23cqw] place-items-center overflow-hidden rounded-[24%] border border-[color-mix(in_oklab,var(--cover-hue)_30%,transparent)] bg-card">
        {icon !== null ? (
          <span className="block aspect-square w-[52%]">
            <PluginIconImage icon={icon} fallback={puzzle} />
          </span>
        ) : (
          <img src={PENGUIN_LOGO_URL} alt="" draggable={false} className="size-full object-cover" />
        )}
      </span>
      {icon !== null && (
        <img
          src={PENGUIN_LOGO_URL}
          alt=""
          draggable={false}
          className="absolute bottom-[4.5cqw] left-[4.5cqw] aspect-square w-[7.5cqw] rounded-[24%]"
        />
      )}
    </div>
  );
}

export function PluginCover({
  row,
  art = null,
  rendition = "thumb",
  eager = false,
  className = "",
}: {
  row: PluginRow;
  /** The curation's art for the row's package; null or absent draws the generated cover. */
  art?: PluginArt | null;
  rendition?: "thumb" | "full";
  /** Load the picture at once: the slide on show, the hero of an open detail. */
  eager?: boolean;
  /** Layout only. */
  className?: string;
}) {
  const image = coverSource(art);
  const url =
    image === null ? null : rendition === "thumb" ? (image.thumb ?? image.src) : image.src;
  // Keyed by URL: a new picture is tried, and awaited, afresh.
  const [loaded, setLoaded] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const pending = url !== null && failed !== url;
  const hue = row.library === undefined ? "slate" : skillTileHue(row.name);
  // The theme picks the hue's step and how much of it tints the field: a dark card needs more.
  const dark = useColorMode() === "dark";
  const [onLight, onDark] = HUES[hue] ?? HUES.slate!;
  const ink = dark ? onDark : onLight;
  const style = {
    "--cover-hue": ink,
    color: ink,
    background:
      pending && image?.tone !== undefined
        ? image.tone
        : `color-mix(in oklab, ${ink} ${dark ? 22 : 14}%, var(--card))`,
  } as CSSProperties;
  return (
    <div
      data-slot="plugin-cover"
      data-hue={hue}
      data-state={!pending ? "generated" : loaded === url ? "loaded" : "loading"}
      style={style}
      className={cn("@container relative block aspect-video w-full overflow-hidden", className)}
    >
      {!pending && <GeneratedArt seed={row.name} icon={marketIcon(row, art) ?? null} />}
      {pending && (
        <img
          key={url}
          src={url}
          alt=""
          draggable={false}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          // A picture already in the cache is complete before React attaches the listener.
          ref={(el) => {
            if (el !== null && el.complete && el.naturalWidth > 0) setLoaded(url);
          }}
          onLoad={() => setLoaded(url)}
          onError={() => setFailed(url)}
          className={cn(
            "absolute inset-0 size-full object-cover transition-opacity ease-out motion-reduce:transition-none",
            loaded === url ? "opacity-100" : "opacity-0",
          )}
        />
      )}
    </div>
  );
}
