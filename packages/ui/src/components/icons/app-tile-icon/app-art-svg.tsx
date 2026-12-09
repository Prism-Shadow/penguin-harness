/**
 * Draws an app's artwork (`app-art.ts`) as one inline SVG at a given edge: each filled layer
 * painted by its role's two stops as a top-to-bottom gradient, so every shape carries the same
 * light from above; a stroked layer and a flat role take their one colour (a gradient over a
 * straight stroke's empty box would paint nothing). The gradients are the artwork's own (ids from
 * `useId`, so two icons on a page never share one) and every colour is a theme token, so the
 * drawing follows the theme and the colour scheme like any other surface.
 *
 * `compact` is the small round mark's drawing: the artwork's own `mark` when it has one, else its
 * layers without those marked `fine` — what still reads at a sidebar row's size.
 */
import { useId } from "react";
import { APP_ART_GRID, artPaint, type AppArt } from "./app-art";

export interface AppArtSvgProps {
  art: AppArt;
  /** Edge of the drawing, in px. */
  size: number;
  /** Draw the small round mark: the artwork's `mark`, else its layers without the `fine` ones. */
  compact?: boolean;
}

export function AppArtSvg({ art, size, compact = false }: AppArtSvgProps) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const drawn = compact ? (art.mark ?? art.layers.filter((layer) => !layer.fine)) : art.layers;
  const layers = drawn.map((layer) => {
    const [top, bottom] = artPaint(art, layer);
    // The flat colour a stroke or a one-stop role takes: the bottom stop, the hue itself.
    return { layer, top, bottom, flat: layer.stroke !== undefined || top === bottom };
  });
  return (
    <svg
      aria-hidden="true"
      data-app-art=""
      width={size}
      height={size}
      viewBox={`0 0 ${APP_ART_GRID} ${APP_ART_GRID}`}
      className="block shrink-0"
    >
      <defs>
        {layers.map(({ top, bottom, flat }, i) =>
          flat ? null : (
            <linearGradient key={i} id={`${id}-${i}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" style={{ stopColor: top }} />
              <stop offset="1" style={{ stopColor: bottom }} />
            </linearGradient>
          ),
        )}
      </defs>
      {layers.map(({ layer, bottom, flat }, i) => {
        const paint = flat ? bottom : `url(#${id}-${i})`;
        return (
          <path
            key={i}
            d={layer.d}
            data-art-role={layer.role}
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
    </svg>
  );
}
