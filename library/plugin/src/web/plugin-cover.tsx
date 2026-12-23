/**
/**
 * A plugin's cover, wherever one is drawn: a market card, the detail's hero. A plugin whose
 * curation opts into a screenshot cover (`art.coverShot`, one of its own screenshots) wears that
 * screenshot, its small rendition on a card and its full one on the detail. Otherwise — no
 * screenshot cover, or one that does not load — the generated cover: the neutral muted inset, a
 * faint motif, and the plugin's icon large in the middle (`PluginTile`, web's one `PluginIcon`
 * from the sources the list and the detail draw, plugin-market.ts `marketIcons`). One recipe
 * wherever a plugin has no screenshot cover, and one icon.
 *
 * While a screenshot is on its way the box holds a flat field in the plugin's hue and the
 * picture fades in over it; the generated drawing is never shown first and then replaced. The box
 * keeps its 16:9 ratio in every state, so nothing around it moves. The generated cover measures
 * itself (container units), so its tile keeps its proportions from a thumbnail to a hero.
 *
 * The hues are content colour, as a plugin's own icon is: they tint the icon, and the flat field
 * that waits for a screenshot.
 */
import { useState, type CSSProperties, type ReactNode } from "react";
import { cn, useColorMode } from "@prismshadow/penguin-kit";
import type { PluginArt } from "@prismshadow/penguin-library-plugin/types";
import { skillTileHue } from "@prismshadow/penguin-web/internal-hub";
import { PluginIcon } from "@prismshadow/penguin-web/internal";
import type { PluginRow } from "./plugin-groups";
import { marketIcons, rowPackage } from "./plugin-market";

/** A plugin's icon in a row, a guide, an install flow or a cover: the one `PluginIcon`, from a market row. */
export function PluginTile({
  row,
  art = null,
  size = 36,
  style,
}: {
  row: PluginRow;
  /** The curation's art for the row's package: the raster icon a remote row borrows. */
  art?: PluginArt | null;
  /** Box edge in px. */
  size?: number;
  style?: CSSProperties;
}) {
  return (
    <PluginIcon
      plugin={{ package: rowPackage(row) ?? row.name, ...marketIcons(row, art) }}
      size={size}
      {...(style !== undefined && { style })}
    />
  );
}

/** A screenshot cover: the full picture and its thumbnail when there is one. */
export interface CoverSource {
  src: string;
  thumb?: string;
}

/** The screenshot cover the curation opts the plugin into; null without one. */
export function coverSource(art: PluginArt | null | undefined): CoverSource | null {
  const shot = art?.coverShot;
  if (shot === undefined) return null;
  return {
    src: shot.url,
    ...(shot.thumbUrl !== undefined ? { thumb: shot.thumbUrl } : {}),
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

// No outlined frames: empty rectangles read as pictures that failed to load.
const MOTIFS = ["rings", "dots", "bands"] as const;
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

/** The motifs, on a 160 × 90 field. */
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
};

/** A URL as a CSS `url()`: a quote, a backslash or a line break in it is escaped. */
function cssUrl(url: string): string {
  return `url("${url.replace(/["\\\n\r\f]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `)}")`;
}

/**
 * The generated cover's drawing: the motif, faint, and the plugin's icon large in the middle.
 */
function GeneratedArt({ row, art }: { row: PluginRow; art: PluginArt | null }) {
  return (
    <div aria-hidden className="absolute inset-0 grid place-items-center">
      <svg
        className="absolute inset-0 size-full text-muted-foreground opacity-20"
        viewBox="0 0 160 90"
        preserveAspectRatio="xMidYMid slice"
        stroke="currentColor"
        strokeWidth={0.7}
      >
        {MOTIF[motifOf(row.name)]}
      </svg>
      {/* The plugin's icon, large: a quarter of the cover's width, whatever the cover's size. */}
      <span data-part="tile" className="relative">
        <PluginTile row={row} art={art} size={64} style={{ width: "23cqw", height: "23cqw" }} />
      </span>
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
  /** The curation's art for the row's package: its screenshot cover, its raster icon. */
  art?: PluginArt | null;
  /** Which rendition of a screenshot cover: a card's small one, or the detail's full one. */
  rendition?: "thumb" | "full";
  /** Load a screenshot cover at once (the detail's hero) rather than lazily. */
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
  const icons = marketIcons(row, art);
  // By the full package name, so another scope's plugin of the same short name is told apart.
  const hue = row.library === undefined ? "slate" : skillTileHue(rowPackage(row) ?? row.name);
  // The theme picks the hue's step and how much of it tints the field: a dark card needs more.
  const dark = useColorMode() === "dark";
  const [onLight, onDark] = HUES[hue] ?? HUES.slate!;
  const ink = dark ? onDark : onLight;
  const style = {
    color: ink,
    // Awaiting a screenshot: the hue's wash. The generated cover is the neutral
    // inset; the hue stays on its icon.
    background: !pending
      ? "var(--muted)"
      : `color-mix(in oklab, ${ink} ${dark ? 22 : 14}%, var(--card))`,
  } satisfies CSSProperties;
  return (
    <div
      data-slot="plugin-cover"
      data-part="cover"
      data-kind={pending ? "shot" : icons.colorIcon !== undefined ? "picture" : "icon"}
      data-hue={hue}
      data-state={!pending ? "generated" : loaded === url ? "loaded" : "loading"}
      style={style}
      className={cn("@container relative block aspect-video w-full overflow-hidden", className)}
    >
      {!pending && <GeneratedArt row={row} art={art} />}
      {pending && (
        <img
          key={url}
          data-part="shot"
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
