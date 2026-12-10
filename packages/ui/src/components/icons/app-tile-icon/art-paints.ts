/**
 * The paints and finishing layers the app drawings share (`app-art-apps.ts`,
 * `app-art-plugins.ts`), so every icon lights its object the same way: a lit body is its ramp's
 * 300 falling to 500, a deep one 500 to 700, a white object on a saturated tile white falling to
 * the tile hue's palest tint, and a highlight is a white veil on the lit side.
 */
import type { AppArtLayer, Paint } from "./app-art";
import { ART_WHITE, pigmentTone, type AppPigment } from "./app-art-palette";

export { pigmentTone as t, ART_WHITE as W };

/** A body in its hue, lit from above: 300 falling to 500. */
export const lit = (p: AppPigment): Paint => [pigmentTone(p, 300), pigmentTone(p, 500)];

/** A body in the hue's deeper half: 500 falling to 700. */
export const deep = (p: AppPigment): Paint => [pigmentTone(p, 500), pigmentTone(p, 700)];

/** A second, paler plane of the same object: 100 falling to 200. */
export const pale = (p: AppPigment): Paint => [pigmentTone(p, 100), pigmentTone(p, 200)];

/** A white object on a saturated tile: white falling to the tile hue's palest tint. */
export const porcelain = (p: AppPigment): Paint => [ART_WHITE, pigmentTone(p, 100)];

/** A white veil on the lit side of a shape: a highlight, dropped from the small round mark. */
export function gloss(d: string, opacity = 0.32): AppArtLayer {
  return { d, fill: ART_WHITE, opacity, fine: true };
}
