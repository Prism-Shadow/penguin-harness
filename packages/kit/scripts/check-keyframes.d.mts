/** The keyframes names `css` uses in `animation` / `animation-name` but does not define. */
export function missingKeyframes(css: string): string[];
/** The endless animations of `css` that change more than a transform or the opacity. */
export function endlessPaints(css: string, shared?: Keyframes): string[];
/** The endless animations a component starts that change more than a transform or the opacity. */
export function endlessInScript(src: string, shared?: Keyframes): string[];
/** Each keyframes rule of `css` with the properties it changes, on top of those of `rules`. */
export function keyframesOf(css: string, rules?: Keyframes): Keyframes;
type Keyframes = Map<string, Set<string>>;
