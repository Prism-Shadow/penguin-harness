/** The keyframes names `css` uses in `animation` / `animation-name` but does not define. */
export function missingKeyframes(css: string): string[];
/** The endless animations of `css` that change more than a transform or the opacity. */
export function endlessPaints(css: string): string[];
