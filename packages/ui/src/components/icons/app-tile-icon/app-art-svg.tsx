/**
 * Draws an app's artwork (`app-art.ts`) as one inline SVG over the box of its tile or disc: the
 * 48-unit grid fills `fraction` of the box and the rest is the tile's margin, so a layer may bleed
 * to the tile's edge (at -6 and 54 for the App Center's four-fifths). Each layer takes its paint
 * — a flat colour, a top-to-bottom pair, or a radial pair lit from the upper left — and the
 * object casts one soft shadow on the tile in the tile's shade, when the icon is large enough for
 * a shadow to read (`lift`). The gradients and the shadow are the artwork's own (ids from
 * `useId`, so two icons on a page never share one).
 *
 * `compact` is the small round mark's drawing: the artwork's own `mark` when it has one, else its
 * layers without those marked `fine` — what still reads at a sidebar row's size.
 */
import { useId } from "react";
import { APP_ART_GRID, type AppArt, type AppArtLayer, type Paint } from "./app-art";
import { APP_TILE_SHADOWS } from "./app-art-palette";

export interface AppArtSvgProps {
  art: AppArt;
  /** Edge of the box the drawing covers (the tile, the disc), in px; `fill` takes its parent's. */
  size: number | "fill";
  /** The share of the box the 48-unit grid fills; the rest is the tile's margin. */
  fraction: number;
  /** Draw the small round mark: the artwork's `mark`, else its layers without the `fine` ones. */
  compact?: boolean;
  /** Cast the object's soft shadow on the tile (ignored for a `flat` artwork). */
  lift?: boolean;
}

/** The artwork's layers in the form asked for. */
export function appArtLayers(art: AppArt, compact: boolean): readonly AppArtLayer[] {
  return compact ? (art.mark ?? art.layers.filter((layer) => !layer.fine)) : art.layers;
}

function Gradient({ id, paint }: { id: string; paint: Exclude<Paint, string> }) {
  if ("radial" in paint) {
    const [inner, outer] = paint.radial;
    return (
      <radialGradient id={id} cx="0.36" cy="0.3" r="0.78">
        <stop offset="0" style={{ stopColor: inner }} />
        <stop offset="1" style={{ stopColor: outer }} />
      </radialGradient>
    );
  }
  const [top, bottom] = paint as readonly [string, string];
  return (
    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" style={{ stopColor: top }} />
      <stop offset="1" style={{ stopColor: bottom }} />
    </linearGradient>
  );
}

/**
 * A stroke's one colour when its paint is a pair: a gradient over a straight stroke's empty box
 * paints nothing, so a stroke takes the pair's lower (or outer) tone.
 */
function flatOf(paint: Exclude<Paint, string>): string {
  return "radial" in paint ? paint.radial[1] : (paint as readonly [string, string])[1];
}

export function AppArtSvg({ art, size, fraction, compact = false, lift = false }: AppArtSvgProps) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const pad = (APP_ART_GRID / fraction - APP_ART_GRID) / 2;
  const span = APP_ART_GRID + 2 * pad;
  const layers = appArtLayers(art, compact);
  const shadow = lift && art.flat !== true;
  return (
    <svg
      aria-hidden="true"
      data-app-art=""
      width={size === "fill" ? "100%" : size}
      height={size === "fill" ? "100%" : size}
      viewBox={`${-pad} ${-pad} ${span} ${span}`}
      className="block shrink-0"
    >
      <defs>
        {layers.map((layer, i) =>
          typeof layer.fill === "string" || layer.stroke !== undefined ? null : (
            <Gradient key={i} id={`${id}-${i}`} paint={layer.fill} />
          ),
        )}
        {shadow ? (
          <filter id={`${id}-lift`} x="-25%" y="-25%" width="150%" height="160%">
            <feDropShadow
              dx="0"
              dy="1.1"
              stdDeviation="1.15"
              style={{ floodColor: APP_TILE_SHADOWS[art.tile], floodOpacity: 1 }}
            />
          </filter>
        ) : null}
      </defs>
      <g filter={shadow ? `url(#${id}-lift)` : undefined}>
        {layers.map((layer, i) => {
          const paint =
            typeof layer.fill === "string"
              ? layer.fill
              : layer.stroke !== undefined
                ? flatOf(layer.fill)
                : `url(#${id}-${i})`;
          return (
            <path
              key={i}
              d={layer.d}
              opacity={layer.opacity}
              style={
                layer.stroke === undefined
                  ? { fill: paint }
                  : {
                      fill: "none",
                      stroke: paint,
                      strokeWidth: layer.stroke,
                      strokeLinecap: "round",
                      strokeLinejoin: "round",
                    }
              }
            />
          );
        })}
      </g>
    </svg>
  );
}
