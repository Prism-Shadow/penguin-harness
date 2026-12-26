/**
 * The sidebar's fold as it runs: the content card's edge, and how other parts go with it.
 *
 * The card carries `--fold` on a transition (window-chrome.css: 1 open, 0 hidden), and that is the
 * fold's clock. Everything else runs an animation of its own plain properties with the same start,
 * duration and curve. Not `--fold` again: an element that animates a custom property has all of its
 * style worked out on every frame, and a `translate` or an `opacity` beside it cannot be left to
 * the compositor.
 */

/** From where to where the fold goes, and where it stands now (1 open, 0 hidden). */
export interface Edge {
  animation: Animation;
  from: number;
  to: number;
  now: number;
}

/**
 * Null once the card has arrived, and in a theme or a system without motion. A fold that has just
 * begun is started here, at the time of the press: left to the browser it would show its first
 * movement a frame later, and later still for the parts the compositor plays beside it.
 */
export function edgeOf(card: HTMLElement): Edge | null {
  const animation = card
    .getAnimations?.()
    .find((running) => (running as Partial<CSSTransition>).transitionProperty === "--fold");
  const effect = animation?.effect as KeyframeEffect | null | undefined;
  if (animation === undefined || !effect) return null;
  animation.startTime ??= document.timeline.currentTime;
  const [from, to] = effect.getKeyframes().map((frame) => Number(frame["--fold"]));
  if (from === undefined || to === undefined) return null;
  return edgeNow({ animation, from, to, now: from });
}

/** The same edge where it stands by now, or null once it has arrived. Reads no style. */
export function edgeNow({ animation, from, to }: Edge): Edge | null {
  const now = from + (to - from) * (animation.effect?.getComputedTiming().progress ?? 1);
  return Math.abs(now - to) < 0.001 ? null : { animation, from, to, now };
}

/**
 * The edge's way once more, begun now. For what comes late, on a busy machine: held to an edge that
 * is nearly there, it would have to cover all of its own way at once.
 */
export function begunNow({ animation, from, to }: Edge): Edge {
  const { duration, easing } = animation.effect!.getTiming();
  const clock = new Animation(new KeyframeEffect(null, null, { duration, easing }));
  clock.startTime = document.timeline.currentTime;
  return { animation: clock, from, to, now: from };
}

/** How a part is drawn with the edge at `fold`: in a straight line, but for the `bends` in it, and
 * at once where it `jumps`. */
export interface Path {
  at: (fold: number) => Record<string, string | number>;
  bends?: number[];
  jumps?: number[];
  pseudoElement?: string;
}

/** How long an edge takes, and its curve. Kept, because asking works out the page's style anew. */
const timings = new WeakMap<Animation, Pick<EffectTiming, "duration" | "easing">>();
function timingOf(animation: Animation) {
  let timing = timings.get(animation);
  if (timing === undefined) {
    const { duration, easing } = animation.effect!.getTiming();
    timings.set(animation, (timing = { duration, easing }));
  }
  return timing;
}

/** Runs a part along with the edge, on the edge's own curve and clock. */
export function run(
  el: Element,
  { at, bends = [], jumps = [], pseudoElement }: Path,
  edge: Edge,
): Animation {
  const { from, to, animation } = edge;
  const { duration, easing } = timingOf(animation);
  const way = (fold: number) => (fold - from) / (to - from);
  // Two keyframes in one place, as it is drawn just before and just after: no frame falls between.
  const after = Math.sign(to - from) * 1e-6;
  const between = [
    ...bends.map((fold) => [fold, 0] as const),
    ...jumps.flatMap((fold) => [[fold, -after] as const, [fold, after] as const]),
  ].filter(([fold]) => way(fold) > 0 && way(fold) < 1);
  const frames = [
    { ...at(from), offset: 0 },
    ...between
      .sort(([a], [b]) => way(a) - way(b))
      .map(([fold, by]) => ({ ...at(fold + by), offset: way(fold) })),
    { ...at(to), offset: 1 },
  ];
  const running = el.animate(frames, { id: "fold", duration, easing, pseudoElement });
  // Started when the edge was, so the two never part, whenever this one gets to run.
  if (animation.startTime === null) running.currentTime = animation.currentTime;
  else running.startTime = animation.startTime;
  return running;
}
