/**
 * What a row gliding over others does to them: their words fade out before the first letters meet
 * and back in once they are past. The rows' fills are washes, and over the desktop window's
 * material or a picture there is no colour to cover the words with.
 */
const SAMPLES = 64;
/**
 * How much earlier the words go, and how much later they come back, where the kit's MotionList
 * moves the rows (ms): it does so on the main thread, up to a frame apart from the fade.
 */
const APART_MS = 17;

/** How far apart the tops of a row and of one drawn over it lie as both set out and as they land. */
export interface Pass {
  from: number;
  to: number;
}

const progressOf = new Map<string, number[]>();

/** How far a glide of this timing has come at each of `SAMPLES` even steps, from 0 to 1. */
function progress(timing: KeyframeAnimationOptions): number[] {
  const key = `${timing.duration} ${timing.easing}`;
  let steps = progressOf.get(key);
  if (!steps) {
    const probe = new Animation(new KeyframeEffect(null, null, timing), null);
    steps = Array.from({ length: SAMPLES + 1 }, (_, i) => {
      probe.currentTime = (Number(timing.duration) * i) / SAMPLES;
      return probe.effect?.getComputedTiming().progress ?? 1;
    });
    progressOf.set(key, steps);
  }
  return steps;
}

/** Whether a row's words have to go for one that passes like this: `height` is a row's. */
export function meets({ from, to }: Pass, height: number): boolean {
  return from * to < 0 || Math.abs(from) < height * 0.75;
}

/**
 * How much of a row's words shows on the way, as keyframes: `steps` is how far the glide has come at
 * even times, `early` how many of them the words go ahead of the letters that would meet them.
 */
export function wayMade(
  steps: readonly number[],
  passes: readonly Pass[],
  height: number,
  early: number,
): { offset: number; opacity: number }[] {
  // Rows side by side don't touch; closer than this, a line of one lies on the other's.
  const near = height * 0.6;
  const last = steps.length - 1;
  const shown = steps.map(() => 1);
  for (const { from, to } of passes) {
    const apart = steps.map((step) => from + (to - from) * step);
    const free = apart.map((by, i) =>
      i > 0 && by * apart[i - 1]! < 0
        ? 0
        : Math.min(1, Math.max(0, (Math.abs(by) - near) / (height - near))),
    );
    for (let i = 0; i <= last; i++) {
      const around = Math.min(early, i, last - i);
      shown[i]! *= Math.min(...free.slice(i - around, i + around + 1));
    }
  }
  return shown
    .map((opacity, i) => ({ offset: i / last, opacity }))
    .filter(
      ({ opacity }, i) =>
        i === 0 || i === last || opacity !== shown[i - 1] || opacity !== shown[i + 1],
    );
}

/**
 * Lets the words of `li` make way for the rows that pass it; `listMoves` says that the MotionList
 * moves them. It reads the page now and returns what starts the fades.
 */
export function makeWay(
  li: HTMLElement,
  passes: readonly Pass[],
  height: number,
  timing: KeyframeAnimationOptions,
  listMoves: boolean,
): () => Animation[] {
  // One at least: between two steps the browser draws a straight line, a little ahead of the rows.
  const early = listMoves ? Math.ceil((APART_MS * SAMPLES) / Number(timing.duration)) : 1;
  const frames = wayMade(progress(timing), passes, height, early);
  // The open conversation keeps its fill: only what is written on it makes way. And the row itself
  // may be fading in or out.
  const open = li.querySelector("[data-session-id][data-active]");
  const parts = Array.from(li.children)
    .flatMap((el) => (el === open ? Array.from(el.children) : [el]))
    .map((el) => [el, Number(getComputedStyle(el).opacity)] as const)
    .filter(([, rest]) => rest > 0);
  return () =>
    parts.map(([el, rest]) =>
      el.animate(
        frames.map(({ offset, opacity }) => ({ offset, opacity: opacity * rest })),
        { duration: timing.duration! },
      ),
    );
}
